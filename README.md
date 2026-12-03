# Rivet
Connect your form to Ratufa


## The page's own submit handler

The page goes first, Ratufa second. When the visitor submits the form:

1. The loader reads what the visitor entered.
2. The page's own submit handler runs as it always did: its validation, its messages, its own save.
3. Ratufa then checks the input against the form's rules and stores the submission, unless the page refused the form.
4. Ratufa shows its thank-you message, unless the page has answered the visitor itself (it removed, hid or emptied the form).

The loader does not stop the `submit` event, so other listeners (analytics, a tag manager) still see it.

### Telling Ratufa that the page refused the form

A page that validates in its own script must tell Ratufa when the input is refused, or the refused input is stored. Any one of these does it:

```html
<!-- 1. onsubmit returns false -->
<form onsubmit="return validateForm(this)">
```

```html
<!-- 2. the failed field is marked, as form libraries do (shadcn/ui, react-hook-form) -->
<input name="email" aria-invalid="true">
```

```js
// 3. a validator on the form element; Ratufa calls it and sends only when it returns true
document.querySelector("form").validator = {
    validate: function () { return myValidation() }
}
```

- Rules written as HTML attributes (`required`, `type="email"`, `maxlength`, `pattern`) need none of this: Ratufa reads them from the form and enforces them itself.
- Only the answer `false` from `onsubmit` counts as a refusal. A handler that returns nothing, or throws, does not stop the form.
- `aria-invalid` has to be set within 50 ms of the submit. A check that waits for a server is too late; use the validator for that case.
- A form with nothing entered at all is never sent.

### Showing your own confirmation

When Ratufa has stored a submission it fires `ratufa:success` on the form. The event bubbles.

```js
document.addEventListener("ratufa:success", function (e) {
    console.log(e.detail.submission_id)   // also e.detail.type
    e.preventDefault()                    // Ratufa then shows no message of its own
})
```

### Forms rendered by a framework

The form does not have to be in the page when the script loads. The loader waits for it, and follows it when the page renders it again (React, Vue, Svelte, Angular). A page with more than one form names the one to connect with `i=<form id>` in the script address.

## version history

### 1.0.16
* can handle multiple forms that are connected to Ratufa
Sample code to connect another form 
```html
<script>
window.addEventListener("load", function() {
    window.RatufaContainer.loadForm({
        clientFormID: "bottom_form",
        ratufaFormID: "vh2z91q5",
        nodeDomain: "localhost:4121"
    })
});
</script>
```