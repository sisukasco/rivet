/**
 * True when the visitor has entered nothing at all: no text, no box ticked,
 * no file chosen and every list left on its first option.
 *
 * Forms built by site builders often validate in their own script and carry
 * no `required` attributes, so no rule Ratufa knows of stops an empty form.
 * An empty submission is never useful to the owner, so it is refused here.
 */
export function isBlankForm(form:HTMLFormElement):boolean
{
    const skip = ["hidden", "submit", "button", "reset", "image"]
    let fillable = 0
    const elements = form.elements
    for(let i=0; i<elements.length; i++)
    {
        const e = elements[i] as HTMLInputElement
        const tag = e.tagName
        if(tag == "TEXTAREA")
        {
            fillable++
            if(e.value.trim() !== ""){ return false }
        }
        else if(tag == "SELECT")
        {
            fillable++
            const sel = elements[i] as HTMLSelectElement
            if(sel.selectedIndex > 0 && sel.value !== ""){ return false }
        }
        else if(tag == "INPUT")
        {
            const type = (e.getAttribute("type") || "text").toLowerCase()
            if(skip.indexOf(type) >= 0){ continue }
            fillable++
            if(type == "checkbox" || type == "radio")
            {
                if(e.checked){ return false }
            }
            else if(type == "file")
            {
                if(e.files && e.files.length > 0){ return false }
            }
            else if(e.value.trim() !== "")
            {
                return false
            }
        }
    }
    return fillable > 0
}
