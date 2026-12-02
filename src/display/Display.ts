import {IDisplay} from "./IDisplay";
import $ from "@sisukas/jquery"
import Popup from "./popup"
import { SubmissionResponse, 
    ThankYouMessage, RedirectURL} from "../api"
    
export class Display implements IDisplay
{
    public popup =  new Popup();
    private form:HTMLFormElement|null=null;
    private thankYou:HTMLElement|null=null;
    private thankYouFor:HTMLFormElement|null=null;
    
    public load()
    {
        this.popup.init();
    }
    public setForm(form:HTMLFormElement)
    {
        if(this.form !== form)
        {
            // The page rendered a new form, so the message for the old one goes.
            this.removeThankYou()
        }
        this.form = form
    }
    private removeThankYou()
    {
        if(this.thankYou && this.thankYou.parentNode)
        {
            this.thankYou.parentNode.removeChild(this.thankYou)
        }
        this.thankYou = null
        this.thankYouFor = null
    }
    /** Takes Ratufa's message away once the page has removed the form it was shown for. */
    public tidy()
    {
        if(this.thankYou && this.thankYouFor && !this.thankYouFor.isConnected)
        {
            this.removeThankYou()
        }
    }
    /**
     * Tells the page that the submission was accepted. A page that wants to
     * show its own confirmation listens for "ratufa:success" and calls
     * preventDefault() on it; Ratufa then shows nothing.
     */
    private announce(resp:SubmissionResponse, form:HTMLFormElement|null):boolean
    {
        if(typeof CustomEvent !== "function")
        {
            return true
        }
        const ev = new CustomEvent("ratufa:success", {
            bubbles: true,
            cancelable: true,
            detail: { submission_id: resp.submission_id, type: resp.type }
        })
        const target:EventTarget = (form && form.isConnected) ? form : document
        return target.dispatchEvent(ev)
    }
    /**
     * `submitted` is the form node the visitor sent. `pageShowsItsOwn` is true
     * when the page has already answered the visitor itself.
     */
    public displayThankYou(resp:SubmissionResponse, submitted?:HTMLFormElement, pageShowsItsOwn=false){
        const form = submitted || this.form
        if(!this.announce(resp, form))
        {
            return
        }
        if(resp.type == "message")
        {
            const tu = resp as ThankYouMessage
            if(pageShowsItsOwn)
            {
                console.log("Ratufa: the form was sent. The page shows its own confirmation.")
            }
            else if(tu.display_style == "replace_form" && form != null && form.isConnected)
            {
                // Hide the form and put the message after it. The form node
                // stays in the page: a framework that rendered the form still
                // owns it, and fails when the node has been taken away.
                this.removeThankYou()
                const box = document.createElement("div")
                box.className = "ratufa-thankyou"
                $(box).html(tu.message)
                form.insertAdjacentElement("afterend", box)
                form.style.display = "none"
                this.thankYou = box
                this.thankYouFor = form
            }
            else
            {
                this.popup.showPopup(tu.message)
            }
        }
        else if(resp.type == "url" )
        {
            const tu = resp as RedirectURL
            if(tu.url.length > 0)
            {
                window.location.href = tu.url    
            }
        }
        else
        {
            console.error("couldn't process the form response ", resp)
        }
    }
}
