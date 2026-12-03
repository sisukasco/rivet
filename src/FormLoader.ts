import {parseUrl} from "query-string";
import $ from "@sisukas/jquery"

export type LoadParams = {
    ratufaFormID:string;
    clientFormID: string;
    nodeDomain: string;
}



export class FormLoader
{
    public error=""
    public ratufaFormID=""
    public clientFormID=""
    public nodeDomain=""
    public partialStatus="none"
    public form:HTMLFormElement|null=null
    

    public collectScriptTagParams():Boolean
    {
        let parsedUrl = getScriptTagURL()
        if( false === parsedUrl ){
            this.error = `Couldn't get the parameters for accessing the form. You have to copy and paste the script tag correctly`;
            return false
        }
        
        if(!parsedUrl.query.f)
        {
            this.error =  `Couldn't get the ID of the form. You have to copy and paste the script tag correctly`;
            return false;            
        }
        
        if(typeof parsedUrl.query.f != "string")
        {
            this.error = `The Ratufa ID Parameter is incorrect. Please copy & paste the code correctly.`
            return false;
        }
        
        this.ratufaFormID = parsedUrl.query.f;
        
        if(parsedUrl.query.n)
        {
            if(typeof parsedUrl.query.n == "string")
            {
                this.nodeDomain = parsedUrl.query.n;
            }
        }
        
        if(parsedUrl.query.i)
        {
            if(typeof parsedUrl.query.i != "string")
            {
                this.error = `The ID of the form is incorrect. Please copy & paste the code correctly.`
                return false;
            }
            this.clientFormID = parsedUrl.query.i;
        }
        
        if(parsedUrl.query.p)
        {
            if(typeof parsedUrl.query.p == "string")
            {
                if(parsedUrl.query.p == "pg"){
                    this.partialStatus="page"
                }else if(parsedUrl.query.p == "f"){
                    this.partialStatus="final"
                }
                
            }
        }
        return true;
    }
    
    /**
     * Why the last findForm() found nothing:
     *  "none" - no matching form in the page (yet)
     *  "many" - several forms and the script tag does not say which one
     *  "duplicate" - several forms carry the ID the script tag names
     */
    public missing:""|"none"|"many"|"duplicate"=""

    /** The form found when the page had only one. */
    private found:HTMLFormElement|null=null

    /**
     * Looks the form up in the page as it is now. Pages built with React, Vue,
     * Svelte or Angular render the form after the script has loaded and replace
     * the node when they render again, so the loader calls this every time
     * instead of keeping the first node it saw.
     */
    public findForm():HTMLFormElement|null
    {
        this.form = null
        this.missing = ""
        if(this.clientFormID)
        {
            let $mf = $('form').filter((_i:number, e:HTMLElement)=> e.id === this.clientFormID);
            if($mf.length <= 0)
            {
                this.missing = "none"
                this.error=`Could not get form with ID: "<code>${this.clientFormID}</code>".
                 <div>Please make sure that the ID is correct.</div>`;
                return null;
            }
            else if($mf.length > 1)
            {
                this.missing = "duplicate"
                this.error=`There are more than one forms with the same form ID: ${this.clientFormID}`
                return null;
            }
            this.form = <HTMLFormElement>($mf[0])
            return this.form;
        }

        const $forms = $('form')
        if($forms.length <= 0)
        {
            this.missing = "none"
            this.error =`Could not find any form in this page. 
            <div>( Hint: form should be enclosed within &lt;form&gt ... &lt;/form&gt tags. )</div>`;
            return null;
        }
        else if($forms.length > 1)
        {
            if(this.found && this.found.isConnected)
            {
                // No ID in the script tag and a second form has appeared since
                // (a search box, a dialog). Stay with the form already connected.
                this.form = this.found
                return this.form
            }
            this.missing = "many"
            this.error = `There are more than one forms in this page. 
            You have to mention the ID of the form to attach to.
            <p>
            See <a href="https://www.ratufa.io/docs/connect-two-forms/">this page for more info.</a>
            </p>
            `
            return null;
        }
        this.form = <HTMLFormElement>($forms[0])
        this.found = this.form
        return this.form;
    }

    /**
     * Reads which Ratufa form to use, from the script tag or from the
     * parameters given to RatufaContainer.loadForm().
     */
    public readParams(params:LoadParams|undefined):boolean
    {
        if(!params)
        {
            return this.collectScriptTagParams() ? true : false
        }
        this.ratufaFormID = params.ratufaFormID;
        this.nodeDomain = params.nodeDomain;
        this.clientFormID = params.clientFormID;
        return true
    }

    public loadForm(params:LoadParams|undefined):boolean
    {
        if(!this.readParams(params))
        {
            return false;
        }
        return this.findForm() !== null
    }
}

export function getScriptTagURL()
{
    let src = $("#ratufa_loader").attr('src')
    if(!src)
    {
        return false;
    }
    return parseUrl(src)
}

