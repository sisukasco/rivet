import {FormLoader, LoadParams} from "./FormLoader"
import {parseFormSettings} from "@sisukas/form-parser";
import {FormSettings} from "./api/settings"
import {RatufaAPI, ComputedPayment} from "./api"
import {FormSubmissionHandler} from "./submission"
import {Entered, readForm} from "./submission/FormSubmissionHandler"
import {isBlankForm} from "./submission/blank"
// @ts-ignore: TS6059: not under 'rootDir'
import thispackage from '../package.json'; 
import payment from "./payment";
import {Display} from "./display/Display";

const version = thispackage.version



/**
 * How long the page's own submit handler gets to check the input and show its
 * messages before Ratufa looks at the result. Long enough for a framework to
 * render (React schedules some updates as a separate task), too short to notice.
 */
const PAGE_HANDLER_WAIT = 50

/** Records whether the page changed the form's content in answer to a submit. */
function watchPage(form:HTMLFormElement)
{
    if(typeof MutationObserver === "undefined")
    {
        return { stop: () => false }
    }
    let changed = false
    const seen = (records:MutationRecord[]) => {
        for(const r of records)
        {
            // Not the form's own attributes: the loader sets novalidate on it.
            if(r.type != "attributes" || r.target !== form){ changed = true }
        }
    }
    const mo = new MutationObserver(seen)
    mo.observe(form, {childList:true, subtree:true, attributes:true, characterData:true})
    return {
        stop: () => { seen(mo.takeRecords()); mo.disconnect(); return changed }
    }
}

/**
 * Reads what the page's onsubmit handler answers for this one submit.
 * `<form onsubmit="return validate()">` and `form.onsubmit = fn` are the one
 * kind of handler that says what it decided: false means the form is refused.
 * Any other answer, or an error thrown by a broken script, is not a refusal;
 * the browser too submits the form in those cases.
 */
function watchOnSubmit(form:HTMLFormElement)
{
    const original = form.onsubmit
    if(typeof original !== "function")
    {
        return { refused: () => false, restore: () => {} }
    }
    let refused = false
    const wrapper = function(this:GlobalEventHandlers, ev:Event)
    {
        const answer = original.call(this, ev as SubmitEvent)
        if(answer === false){ refused = true }
        return answer
    }
    form.onsubmit = wrapper
    return {
        refused: () => refused,
        restore: () => { if(form.onsubmit === wrapper){ form.onsubmit = original } }
    }
}

/**
 * True when the page's own validation has marked a field as wrong.
 * aria-invalid is what form libraries and generated forms set on a field
 * that failed their check.
 */
function pageRefused(form:HTMLFormElement):boolean
{
    return form.isConnected && form.querySelector('[aria-invalid="true"]') !== null
}

function hidden(el:HTMLElement):boolean
{
    for(let n:HTMLElement|null = el; n; n = n.parentElement)
    {
        if(window.getComputedStyle(n).display == "none"){ return true }
    }
    return false
}

/**
 * True when the page has dealt with the submission in its own way: it took
 * the form away, hid it, or emptied it. Such a page shows its own
 * confirmation, so Ratufa shows none.
 */
function pageShowsItsOwn(form:HTMLFormElement, entered:Entered):boolean
{
    if(!form.isConnected || hidden(form)){ return true }
    return !entered.blank && isBlankForm(form)
}

export class Ratufa 
{
    private display = new Display();
    private formSettings:FormSettings|null=null
    private ratufaFormID:string=""
    private api:RatufaAPI|null = null
    /** The form node the page shows now. */
    private form:HTMLFormElement|null=null;
    private version=version;
    private locator = new FormLoader()
    /** One handler per form node, made once: resolves to null when preparing failed. */
    private prepared = new WeakMap<HTMLFormElement, Promise<FormSubmissionHandler|null>>()
    private submitting=false
    /** The submit token is good for one submission; fetch a new one after it. */
    private tokenUsed=false
    private renewing:Promise<void>|null=null
    private fieldsPosted=false
    private paymentChecked=false
    private paymentScriptsLoaded=false
    /** True in the popup window that returns from a payment page: nothing to bind there. */
    private inactive=false
    private observer:MutationObserver|null=null
    private checkScheduled=false
    
     
    public async load(params:LoadParams|undefined)
    {
        console.log("Ratufa loader version ", this.version)
        this.display.load();
        const fl = this.locator
        if(!fl.readParams(params))
        {
            this.display.popup.showPopup(fl.error)
            return false;
        }
        this.ratufaFormID = fl.ratufaFormID
        this.api = new RatufaAPI(this.ratufaFormID, fl.nodeDomain)

        // One listener for the life of the page, on window and in the capture
        // phase. It does not hold on to a form node, so it keeps working when
        // the page renders the form late or replaces it, and it reads the
        // visitor's input before any handler of the page can change it.
        window.addEventListener("submit", this.submitListener, true)
        this.watchForForm()

        const form = fl.findForm()
        if(form)
        {
            return (await this.makeCurrent(form)) !== null
        }
        if(fl.missing == "none")
        {
            // Pages built with a framework render the form after this script
            // has loaded, and a site may carry the script on pages that have
            // no form. Wait for the form; do not interrupt the visitor.
            console.log("Ratufa: no form in the page yet. Waiting for one.")
        }
        else
        {
            this.display.popup.showPopup(fl.error)
        }
        return false;
    }

    /**
     * Stops this loader: no more submits are handled and the page is no
     * longer watched. For pages that load the form by hand with
     * RatufaContainer.loadForm() and want to take it down again.
     */
    public unload()
    {
        window.removeEventListener("submit", this.submitListener, true)
        if(this.observer)
        {
            this.observer.disconnect()
            this.observer = null
        }
        this.inactive = true
    }

    private watchForForm()
    {
        if(this.observer || typeof MutationObserver === "undefined")
        {
            return
        }
        this.observer = new MutationObserver(()=>{
            if(this.checkScheduled){ return }
            this.checkScheduled = true
            window.setTimeout(()=>{
                this.checkScheduled = false
                this.checkForForm()
            }, 100)
        })
        this.observer.observe(document.documentElement, {childList:true, subtree:true})
    }

    private checkForForm()
    {
        if(this.inactive){ return }
        this.display.tidy()
        const form = this.locator.findForm()
        if(form && form !== this.form)
        {
            this.makeCurrent(form)
        }
    }

    private makeCurrent(form:HTMLFormElement)
    {
        this.form = form
        this.display.setForm(form)
        return this.prepare(form)
    }

    private prepare(form:HTMLFormElement):Promise<FormSubmissionHandler|null>
    {
        let p = this.prepared.get(form)
        if(!p)
        {
            p = this.attach(form).catch((e)=>{
                console.error("Ratufa: could not prepare the form ", e)
                return null
            })
            this.prepared.set(form, p)
        }
        return p
    }

    /** Gets the form's settings and a submit token. */
    private renewSettings():Promise<void>
    {
        if(!this.renewing)
        {
            const fl = this.locator
            const isPartial = (fl.partialStatus == "page" || fl.partialStatus == "final")
            const tokenField= fl.ratufaFormID+"_token"
            const prev_token = localStorage.getItem(tokenField);
            this.renewing = this.api!.loadFormSettings(prev_token, isPartial).then((settings)=>{
                this.formSettings = settings
                this.tokenUsed = false
                if(settings && settings.token)
                {
                    localStorage.setItem(tokenField, settings.token)
                }
            }).finally(()=>{
                this.renewing = null
            })
        }
        return this.renewing
    }

    /**
     * Prepares one form node: gets the submit token and the form's settings,
     * reports the fields on first use, and binds the upload fields.
     * Runs once for every node the page renders.
     */
    private async attach(form:HTMLFormElement):Promise<FormSubmissionHandler|null>
    {
        const fl = this.locator
        if(!this.api){ return null }

        if(!this.paymentChecked)
        {
            this.paymentChecked = true
            const presp = await payment.handleInProgressCase(this.ratufaFormID)
            if(presp)
            {
                this.inactive = true
                return null;
            }    
        }

        if(!this.formSettings || this.tokenUsed)
        {
            await this.renewSettings()
        }
        if(!this.formSettings){ return null }
        
        if(this.formSettings.override_validation_handling === true)
        {
            //Turn off browser's default validation handling 
            form.noValidate = true;    
        }
        
        if(this.formSettings.loader_token === "yes" && !this.fieldsPosted)
        {
            let strfs = parseFormSettings(form);
            let fs = JSON.parse(strfs)
            
            fs.timezone = ''
            fs.source_url = window.location.href
            
            try{
                fs.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;    
            }catch(e){
                fs.timezone = ''
            }
            try{
                await this.api.postFormSettings(fs);
                this.fieldsPosted = true
            }catch(e){
                this.display.popup.showPopup((e as Error).message)
                return null;
            }
            
        }
        if(this.formSettings.payment_processor && !this.paymentScriptsLoaded)
        {
            this.paymentScriptsLoaded = true
            this.formSettings.payment_api_key &&
            payment.loadScripts(this.formSettings.payment_processor,
                this.formSettings.payment_api_key);
        }
        
        const handler = new FormSubmissionHandler(form, 
            this.formSettings, this.api)
        
        if(fl.partialStatus == "page")
        {
            handler.markPartial()
        }
        else if(fl.partialStatus == "final")
        {
            handler.markFinal()
        }
        return handler;
    }
    
    public async commitSubmission(formID:string)
    {
        const tokenField= formID+"_token"
        const token = localStorage.getItem(tokenField);
        if(!token || token.length <= 0){
            return false
        }
        const api = new RatufaAPI(formID, "")
        const res = await api.commitSubmission(token)
        return res
    }
    
    
    /**
     * The page goes first, Ratufa second. The event is not stopped, so a
     * submit handler written by the page or generated by a site builder runs
     * as it always did: it checks the input, shows its messages and may save
     * the submission its own way. Ratufa reads what the visitor entered
     * before that handler runs, waits for it to finish, and sends the form
     * unless the page's validation refused it: form.validator.validate()
     * or the onsubmit handler returned false, or a field is marked
     * aria-invalid.
     */
    private submitListener = (e:Event) =>
    {
        if(this.inactive){ return }
        const form = this.locator.findForm()
        if(!form || e.target !== form)
        {
            return
        }
        e.preventDefault()
        if(form.validator && 
           form.validator.validate && 
           !form.validator.validate())
        {
            console.log("The form had validator. Validator returned false. So not submitting")
            return
        }
        if(this.submitting)
        {
            return
        }
        this.submitting = true
        if(form !== this.form)
        {
            this.makeCurrent(form)
        }
        const entered = readForm(form)
        const page = watchPage(form)
        const own = watchOnSubmit(form)
        window.setTimeout(async ()=>{
            const pageReacted = page.stop()
            own.restore()
            try
            {
                if(own.refused() || pageRefused(form))
                {
                    console.log("Ratufa: the page's own validation refused the form. Not sending.")
                    return
                }
                await this.submitForm(form, entered, pageReacted)
            }
            catch(err)
            {
                console.error("Ratufa: could not send the form ", err)
            }
            finally
            {
                this.submitting = false
            }
        }, PAGE_HANDLER_WAIT)
    }

    private async submitForm(form:HTMLFormElement, entered:Entered, pageReacted:boolean)
    {
        let handler = await this.prepare(form)
        if(!handler && !this.inactive)
        {
            // Preparing the form failed earlier, for example the network was down. Try once more.
            this.prepared.delete(form)
            handler = await this.prepare(form)
        }
        if(this.inactive)
        {
            return false
        }
        if(handler && this.tokenUsed)
        {
            try{ await this.renewSettings() }catch(e){ handler = null }
        }
        if(!handler || !this.formSettings)
        {
            this.display.popup.showPopup("The form could not be sent right now. Please try again in a moment.")
            return false
        }
        handler.setSettings(this.formSettings)
        
        const res = await handler.submit(this.display, entered)
        this.display.popup.hide()
        if(res.has_errors) 
        {
            if(res.blank && pageReacted)
            {
                // The page answered the empty form with messages of its own.
                return false
            }
            if(res.errors != undefined && res.errors.length > 0)
            {
                this.display.popup.showPopup(this.errorList(res.errors))    
            }
            return false; 
        }
        else
        {
            this.tokenUsed = true
            // Have the next token ready for a second submission from this page.
            this.renewSettings().catch(() => {})
            let tu = null
            if(res.response?.type == "payment")
            {
                const pmnt = res.response as ComputedPayment
                this.api && payment.showPopup(this.ratufaFormID, pmnt, this.display, this.api)
            } 
            else
            {
                tu = res.response
                if(tu)
                {
                    this.display.displayThankYou(tu, form, pageShowsItsOwn(form, entered))
                }
                else
                {
                    console.error("Thankyou page is empty in the response ")
                }
            }
        }
        return false
    }
    
    private errorList(errs:string[])
    {
        let ret=""
        for(let err of errs)
        {
            ret += "<li>"+err+"</li>"
        }
        return("<ul>"+ret+"</ul>")
    }
    
}
