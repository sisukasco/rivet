/**
 * The loader on pages that render the form themselves (React, Vue, Svelte,
 * Angular, or a script on the page): the form appears late, is replaced, and
 * has a submit handler of its own.
 */
import {Ratufa} from "../src/Ratufa"

const mockApi = {
    loadFormSettings: jest.fn(),
    postFormSettings: jest.fn(),
    postForm: jest.fn(),
    uploadFile: jest.fn(),
}
jest.mock("../src/api/RatufaAPI", () => ({
    RatufaAPI: jest.fn().mockImplementation(() => mockApi)
}))
// The field parser pulls in a package that ships TypeScript source, which only webpack compiles.
jest.mock("@sisukas/form-parser", () => ({
    parseFormSettings: jest.fn(() => "{}")
}))
jest.mock("../src/submission/location", () => ({
    getLocation: jest.fn(() => Promise.resolve({}))
}))

const FORM = `<form>
    <input name="name"><input name="email" type="email"><textarea name="message"></textarea>
    <button type="submit">Send</button>
</form>`
const SCRIPT = `<script id="ratufa_loader" src="https://www.example.test/c/ld.js?f=abc123&n=n1.example.test"></script>`

const wait = (ms:number) => new Promise((r) => setTimeout(r, ms))

function fill(form:HTMLFormElement)
{
    (form.querySelector('[name="name"]') as HTMLInputElement).value = "Ada";
    (form.querySelector('[name="email"]') as HTMLInputElement).value = "ada@example.com";
    (form.querySelector('[name="message"]') as HTMLTextAreaElement).value = "Hello"
}

async function submit(form:HTMLFormElement)
{
    const ev = new Event("submit", {bubbles:true, cancelable:true})
    form.dispatchEvent(ev)
    await wait(150) // the loader gives the page's own handler 50 ms before it sends
    return ev
}

const theForm = () => document.querySelector("form") as HTMLFormElement
const popupText = () => {
    const p = document.querySelector("#ratufa_popup") as HTMLElement
    return p && p.style.visibility == "visible" ? (p.querySelector(".ratufa-popup-content") as HTMLElement).innerHTML : ""
}

let ratufa:Ratufa
let tokens = 0

beforeEach(()=>{
    localStorage.clear()
    sessionStorage.clear()
    tokens = 0
    mockApi.loadFormSettings.mockReset().mockImplementation(() => Promise.resolve({
        token: "token" + (++tokens),
        override_validation_handling: true,
        fields: [
            {name:"name", type:"text", validations:{}},
            {name:"email", type:"email", validations:{}},
            {name:"message", type:"textarea", validations:{}},
        ],
    }))
    mockApi.postFormSettings.mockReset().mockResolvedValue({})
    mockApi.postForm.mockReset().mockResolvedValue({
        type: "message", display_style: "replace_form",
        message: "<h2>Thank You!</h2>", submission_id: "sub1",
    })
    ratufa = new Ratufa()
})

afterEach(()=>{
    ratufa.unload()
    document.body.innerHTML = ""
})

describe("form already in the page",()=>{
    test("the page's own submit handler runs first, then the form is sent once",async ()=>{
        document.body.innerHTML = `<div id="root">${FORM}</div>${SCRIPT}`
        const pageHandler = jest.fn((e:Event) => e.preventDefault())
        theForm().addEventListener("submit", pageHandler)
        const rootHandler = jest.fn()
        document.querySelector("#root")!.addEventListener("submit", rootHandler)

        expect(await ratufa.load(undefined)).toBe(true)
        fill(theForm())
        const ev = await submit(theForm())

        expect(ev.defaultPrevented).toBe(true)
        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
        expect(mockApi.postForm.mock.calls[0][0].form_data).toMatchObject({name:"Ada", email:"ada@example.com", message:"Hello"})
        expect(pageHandler).toHaveBeenCalledTimes(1)
        expect(rootHandler).toHaveBeenCalledTimes(1)
        expect(pageHandler.mock.invocationCallOrder[0]).toBeLessThan(mockApi.postForm.mock.invocationCallOrder[0])
    })

    test("the thank-you is shown after the form, and the form node stays in the page",async ()=>{
        document.body.innerHTML = `<div id="root">${FORM}</div>${SCRIPT}`
        await ratufa.load(undefined)
        const form = theForm()
        fill(form)
        await submit(form)

        expect(form.isConnected).toBe(true)
        expect(form.parentNode).toBe(document.querySelector("#root"))
        expect(form.style.display).toBe("none")
        const box = form.nextElementSibling as HTMLElement
        expect(box.className).toBe("ratufa-thankyou")
        expect(box.innerHTML).toContain("Thank You!")
    })

    test("a page that handles ratufa:success shows its own message",async ()=>{
        document.body.innerHTML = `<div id="root">${FORM}</div>${SCRIPT}`
        await ratufa.load(undefined)
        const form = theForm()
        const seen:any[] = []
        document.addEventListener("ratufa:success", (e) => { seen.push((e as CustomEvent).detail); e.preventDefault() }, {once:true})
        fill(form)
        await submit(form)

        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
        expect(seen).toEqual([{submission_id:"sub1", type:"message"}])
        expect(form.style.display).toBe("")
        expect(document.querySelector(".ratufa-thankyou")).toBeNull()
    })

    test("an empty form is refused",async ()=>{
        document.body.innerHTML = `${FORM}${SCRIPT}`
        await ratufa.load(undefined)
        await submit(theForm())

        expect(mockApi.postForm).not.toHaveBeenCalled()
        expect(popupText()).toContain("Please fill in the form")
    })

    test("a second click while the first is being sent does not send twice",async ()=>{
        document.body.innerHTML = `${FORM}${SCRIPT}`
        await ratufa.load(undefined)
        fill(theForm())
        theForm().dispatchEvent(new Event("submit", {bubbles:true, cancelable:true}))
        await submit(theForm())

        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
    })
})

describe("the page's own validator",()=>{
    test("when it refuses, nothing is sent and the page's handler still runs",async ()=>{
        document.body.innerHTML = `${FORM}${SCRIPT}`
        const pageHandler = jest.fn()
        theForm().addEventListener("submit", pageHandler);
        (theForm() as any).validator = { validate: () => false }
        await ratufa.load(undefined)
        fill(theForm())
        const ev = await submit(theForm())

        expect(ev.defaultPrevented).toBe(true)
        expect(mockApi.postForm).not.toHaveBeenCalled()
        expect(pageHandler).toHaveBeenCalledTimes(1)
    })

    test("when it accepts, the page's handler runs and Ratufa sends",async ()=>{
        document.body.innerHTML = `${FORM}${SCRIPT}`
        const pageHandler = jest.fn()
        theForm().addEventListener("submit", pageHandler);
        (theForm() as any).validator = { validate: () => true }
        await ratufa.load(undefined)
        fill(theForm())
        await submit(theForm())

        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
        expect(pageHandler).toHaveBeenCalledTimes(1)
    })
})

describe("a page with an onsubmit handler",()=>{
    test("when it returns false, nothing is sent, and the handler is left as it was",async ()=>{
        document.body.innerHTML = `${FORM}${SCRIPT}`
        await ratufa.load(undefined)
        const form = theForm()
        const validate = jest.fn(() => false)
        form.onsubmit = validate
        fill(form)
        await submit(form)

        expect(validate).toHaveBeenCalledTimes(1)
        expect(mockApi.postForm).not.toHaveBeenCalled()
        expect(popupText()).toBe("")
        expect(form.onsubmit).toBe(validate)
    })

    test("when it returns true, the form is sent",async ()=>{
        document.body.innerHTML = `${FORM}${SCRIPT}`
        await ratufa.load(undefined)
        const form = theForm()
        const validate = jest.fn(() => true)
        form.onsubmit = validate
        fill(form)
        await submit(form)

        expect(validate).toHaveBeenCalledTimes(1)
        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
        expect(form.onsubmit).toBe(validate)
    })

    test("refused once, corrected, then sent",async ()=>{
        document.body.innerHTML = `${FORM}${SCRIPT}`
        await ratufa.load(undefined)
        const form = theForm()
        form.onsubmit = () => (form.querySelector('[name="name"]') as HTMLInputElement).value !== ""
        ;(form.querySelector('[name="message"]') as HTMLTextAreaElement).value = "Hello"
        await submit(form)
        expect(mockApi.postForm).not.toHaveBeenCalled()

        fill(form)
        await submit(form)
        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
    })

    test("a handler that answers nothing, as an async one does, is not a refusal",async ()=>{
        document.body.innerHTML = `${FORM}${SCRIPT}`
        await ratufa.load(undefined)
        const form = theForm()
        form.onsubmit = (async (e:Event) => { e.preventDefault() }) as any
        fill(form)
        await submit(form)

        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
    })

    test("a handler that throws is not a refusal: a broken script must not stop the form",async ()=>{
        document.body.innerHTML = `${FORM}${SCRIPT}`
        await ratufa.load(undefined)
        const form = theForm()
        // jsdom reports the error of an event handler on window and on the console
        jest.spyOn(console, "error").mockImplementation(() => {})
        const onError = (e:Event) => e.preventDefault()
        window.addEventListener("error", onError)
        form.onsubmit = () => { throw new Error("validation script is broken") }
        fill(form)
        await submit(form)
        window.removeEventListener("error", onError)

        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
    })
})

describe("a page with a submit handler of its own",()=>{
    const ENTERED = {name:"Ada", email:"ada@example.com", message:"Hello"}

    test("when its validation marks a field as wrong, nothing is sent",async ()=>{
        document.body.innerHTML = `<div id="root">${FORM}</div>${SCRIPT}`
        await ratufa.load(undefined)
        const form = theForm()
        form.addEventListener("submit", (e) => {
            e.preventDefault()
            // a framework renders its errors a moment after the handler returns
            setTimeout(() => form.querySelector('[name="email"]')!.setAttribute("aria-invalid", "true"), 0)
        })
        fill(form)
        await submit(form)

        expect(mockApi.postForm).not.toHaveBeenCalled()
        expect(popupText()).toBe("")

        // the visitor corrects the field and the page clears the mark
        form.addEventListener("submit", () => {
            setTimeout(() => form.querySelector('[name="email"]')!.removeAttribute("aria-invalid"), 5)
        })
        await submit(form)
        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
    })

    test("when it takes the form away at once, what the visitor entered is still sent, and Ratufa shows no message",async ()=>{
        document.body.innerHTML = `<div id="root">${FORM}</div>${SCRIPT}`
        await ratufa.load(undefined)
        const form = theForm()
        form.addEventListener("submit", (e) => {
            e.preventDefault()
            document.querySelector("#root")!.innerHTML = `<p id="site-thanks">Thanks from the site</p>`
        })
        fill(form)
        await submit(form)

        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
        expect(mockApi.postForm.mock.calls[0][0].form_data).toMatchObject(ENTERED)
        expect(document.querySelector(".ratufa-thankyou")).toBeNull()
        expect(popupText()).toBe("")
        expect(document.querySelector("#site-thanks")).not.toBeNull()
    })

    test("when it empties the fields, what the visitor entered is still sent, and Ratufa shows no message",async ()=>{
        document.body.innerHTML = `<div id="root">${FORM}</div>${SCRIPT}`
        await ratufa.load(undefined)
        const form = theForm()
        form.addEventListener("submit", (e) => { e.preventDefault(); form.reset() })
        const seen:any[] = []
        document.addEventListener("ratufa:success", (e) => seen.push((e as CustomEvent).detail), {once:true})
        fill(form)
        await submit(form)

        expect(mockApi.postForm.mock.calls[0][0].form_data).toMatchObject(ENTERED)
        expect(document.querySelector(".ratufa-thankyou")).toBeNull()
        expect(form.style.display).toBe("")
        expect(seen.length).toBe(1)
    })

    test("when it is slower than Ratufa, Ratufa's message gives way to the page's",async ()=>{
        document.body.innerHTML = `<div id="root">${FORM}</div>${SCRIPT}`
        await ratufa.load(undefined)
        const form = theForm()
        const root = document.querySelector("#root")!
        form.addEventListener("submit", (e) => {
            e.preventDefault()
            setTimeout(() => {
                root.removeChild(form)
                root.insertAdjacentHTML("beforeend", `<p id="site-thanks">Thanks from the site</p>`)
            }, 300)
        })
        fill(form)
        await submit(form)
        expect(document.querySelectorAll(".ratufa-thankyou").length).toBe(1)

        await wait(450)
        expect(document.querySelectorAll(".ratufa-thankyou").length).toBe(0)
        expect(document.querySelector("#site-thanks")).not.toBeNull()
    })

    test("when it answers an empty form with its own messages, Ratufa adds none",async ()=>{
        document.body.innerHTML = `<div id="root">${FORM}</div>${SCRIPT}`
        await ratufa.load(undefined)
        const form = theForm()
        form.addEventListener("submit", (e) => {
            e.preventDefault()
            form.insertAdjacentHTML("afterbegin", `<p class="err">Please enter your name</p>`)
        })
        await submit(form)

        expect(mockApi.postForm).not.toHaveBeenCalled()
        expect(popupText()).toBe("")
    })

    test("the same form sent twice gets a new token for the second send",async ()=>{
        document.body.innerHTML = `<div id="root">${FORM}</div>${SCRIPT}`
        await ratufa.load(undefined)
        const form = theForm()
        form.addEventListener("submit", (e) => { e.preventDefault(); form.reset() })
        // One form node has one record, so note each token as it is sent.
        const sent:string[] = []
        mockApi.postForm.mockImplementation((rec:any) => {
            sent.push(rec.token)
            return Promise.resolve({type:"message", display_style:"replace_form", message:"<h2>Thank You!</h2>", submission_id:"sub"})
        })
        fill(form)
        await submit(form)
        fill(form)
        await submit(form)

        expect(sent).toEqual(["token1", "token2"])
    })
})

describe("form rendered after the script has loaded",()=>{
    test("no form yet: nothing is shown to the visitor and nothing is fetched",async ()=>{
        document.body.innerHTML = `<div id="root"></div>${SCRIPT}`
        expect(await ratufa.load(undefined)).toBe(false)

        expect(popupText()).toBe("")
        expect(mockApi.loadFormSettings).not.toHaveBeenCalled()
    })

    test("the form is picked up when it appears",async ()=>{
        document.body.innerHTML = `<div id="root"></div>${SCRIPT}`
        await ratufa.load(undefined)
        document.querySelector("#root")!.innerHTML = FORM
        await wait(200)

        expect(mockApi.loadFormSettings).toHaveBeenCalledTimes(1)
        fill(theForm())
        await submit(theForm())
        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
    })

    test("a form submitted before the loader noticed it is still sent",async ()=>{
        document.body.innerHTML = `<div id="root"></div>${SCRIPT}`
        await ratufa.load(undefined)
        document.querySelector("#root")!.innerHTML = FORM
        fill(theForm())
        const ev = await submit(theForm())

        expect(ev.defaultPrevented).toBe(true)
        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
    })
})

describe("form rendered again",()=>{
    test("the new node is the one that is sent",async ()=>{
        document.body.innerHTML = `<div id="root">${FORM}</div>${SCRIPT}`
        await ratufa.load(undefined)
        const first = theForm()
        document.querySelector("#root")!.innerHTML = FORM
        await wait(200)
        const second = theForm()
        expect(second).not.toBe(first)

        fill(second)
        await submit(second)
        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
        expect(second.nextElementSibling!.className).toBe("ratufa-thankyou")
    })

    test("after a send, a fresh form gets a fresh token and the old thank-you goes",async ()=>{
        document.body.innerHTML = `<div id="root"><div id="slot">${FORM}</div></div>${SCRIPT}`
        await ratufa.load(undefined)
        fill(theForm())
        await submit(theForm())
        expect(mockApi.postForm.mock.calls[0][0].token).toBe("token1")
        expect(document.querySelectorAll(".ratufa-thankyou").length).toBe(1)

        // The page puts a new form next to what is there, as a framework does on a re-render.
        theForm().remove()
        document.querySelector("#slot")!.insertAdjacentHTML("afterbegin", FORM)
        await wait(200)
        expect(document.querySelectorAll(".ratufa-thankyou").length).toBe(0)

        fill(theForm())
        await submit(theForm())
        expect(mockApi.postForm).toHaveBeenCalledTimes(2)
        expect(mockApi.postForm.mock.calls[1][0].token).toBe("token2")
    })
})

describe("which form",()=>{
    test("with a form ID in the script tag, other forms are left alone",async ()=>{
        document.body.innerHTML = `<form id="newsletter"><input name="email"></form>
            <form id="contact"><input name="name"><button type="submit">Send</button></form>
            <script id="ratufa_loader" src="https://www.example.test/c/ld.js?f=abc123&n=n1.example.test&i=contact"></script>`
        await ratufa.load(undefined)
        const newsletter = document.querySelector("#newsletter") as HTMLFormElement
        const newsletterHandler = jest.fn((e:Event) => e.preventDefault())
        newsletter.addEventListener("submit", newsletterHandler)
        ;(newsletter.querySelector("input") as HTMLInputElement).value = "a@example.com"
        await submit(newsletter)

        expect(newsletterHandler).toHaveBeenCalledTimes(1)
        expect(mockApi.postForm).not.toHaveBeenCalled()

        const contact = document.querySelector("#contact") as HTMLFormElement
        ;(contact.querySelector("input") as HTMLInputElement).value = "Ada"
        await submit(contact)
        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
    })

    test("no ID, and a second form appears after the first was connected: the first still works",async ()=>{
        document.body.innerHTML = `<div id="root">${FORM}</div>${SCRIPT}`
        await ratufa.load(undefined)
        const contact = theForm()
        document.body.insertAdjacentHTML("afterbegin", `<form id="search"><input name="q"></form>`)
        await wait(200)
        fill(contact)
        await submit(contact)

        expect(popupText()).toBe("")
        expect(mockApi.postForm).toHaveBeenCalledTimes(1)
        expect(mockApi.postForm.mock.calls[0][0].form_data).toMatchObject({name:"Ada"})
    })

    test("two forms and no ID: the owner is told, as before",async ()=>{
        document.body.innerHTML = `<form></form><form></form>${SCRIPT}`
        expect(await ratufa.load(undefined)).toBe(false)
        expect(popupText()).toContain("more than one forms")
    })

    test("when the settings cannot be fetched, the visitor is told on submit",async ()=>{
        document.body.innerHTML = `${FORM}${SCRIPT}`
        mockApi.loadFormSettings.mockReset().mockRejectedValue(new Error("Network Error"))
        jest.spyOn(console, "error").mockImplementation(() => {})
        expect(await ratufa.load(undefined)).toBe(false)
        fill(theForm())
        const ev = await submit(theForm())

        expect(ev.defaultPrevented).toBe(true)
        expect(mockApi.postForm).not.toHaveBeenCalled()
        expect(popupText()).toContain("could not be sent")
    })
})
