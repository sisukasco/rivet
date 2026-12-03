import {isBlankForm} from "../src/submission/blank"

function form(html:string):HTMLFormElement
{
    document.body.innerHTML = `<form>${html}</form>`
    return document.querySelector("form") as HTMLFormElement
}

describe("blank form",()=>{
    test("nothing typed is blank",()=>{
        expect(isBlankForm(form(`<input name="name"><input type="email" name="email"><textarea name="message"></textarea>`))).toBe(true)
    })
    test("spaces only is blank",()=>{
        expect(isBlankForm(form(`<input name="name" value="   "><textarea name="message"> \n </textarea>`))).toBe(true)
    })
    test("one field typed is not blank",()=>{
        expect(isBlankForm(form(`<input name="name"><textarea name="message">hello</textarea>`))).toBe(false)
    })
    test("hidden fields and buttons do not count",()=>{
        expect(isBlankForm(form(`<input type="hidden" name="page" value="contact"><input name="name"><input type="submit" value="Send">`))).toBe(true)
    })
    test("a ticked box is not blank",()=>{
        expect(isBlankForm(form(`<input name="name"><input type="checkbox" name="agree" checked>`))).toBe(false)
    })
    test("lists left on the first option are blank, a chosen option is not",()=>{
        expect(isBlankForm(form(`<input name="name"><select name="topic"><option>Choose</option><option>Sales</option></select>`))).toBe(true)
        expect(isBlankForm(form(`<input name="name"><select name="topic"><option>Choose</option><option selected>Sales</option></select>`))).toBe(false)
    })
    test("a form with nothing to fill in is not blank",()=>{
        expect(isBlankForm(form(`<input type="hidden" name="plan" value="pro"><button type="submit">Request a call</button>`))).toBe(false)
    })
})
