"use strict";
window.addEventListener("message", event => {
    if (event.source !== parent || event.data?.type !== "preview") return;
    const parsed = new DOMParser().parseFromString(event.data.html, "text/html");
    for (const element of parsed.querySelectorAll("script,iframe,object,embed,base,meta,link,form")) element.remove();
    for (const element of parsed.querySelectorAll("*")) {
        for (const attribute of [...element.attributes]) {
            if (/^on/i.test(attribute.name) || ["href","srcdoc","action","formaction"].includes(attribute.name)) {
                element.removeAttribute(attribute.name);
            }
        }
    }
    document.head.append(...parsed.head.querySelectorAll("style"));
    document.body.replaceChildren(...parsed.body.childNodes);
});
