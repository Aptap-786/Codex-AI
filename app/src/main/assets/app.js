"use strict";

const $ = id => document.getElementById(id);
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character =>
    ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[character]);
const paths = {
    menu:"M4 6h16M4 12h16M4 18h16", plus:"M12 5v14M5 12h14",
    send:"m4 4 16 8-16 8 3-8-3-8Zm3 8h13",
    mic:"M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1M12 19v3",
    folder:"M3 6h7l2 2h9v11H3z", file:"M6 3h8l4 4v14H6zM14 3v5h4",
    code:"m8 6-6 6 6 6m8-12 6 6-6 6", gear:"M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z",
    cloud:"M6 18a4 4 0 1 1 0-8 6 6 0 0 1 11-2 5 5 0 0 1 0 10z",
    check:"m4 12 5 5L20 6", close:"m5 5 14 14M19 5 5 19",
    clock:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4v5l4 2",
    plug:"M8 3v6m8-6v6M6 9h12v2a6 6 0 0 1-12 0zm6 8v4",
    terminal:"m4 6 6 6-6 6m8 0h8"
};
const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + paths[name] + '"/></svg>';
for (const [id, name] of Object.entries({menu:"menu",newchat:"plus",add:"plus",mic:"mic",send:"send"})) $(id).innerHTML = icon(name);

const initialFiles = {
    "search.py": 'def search_notes(notes, query):\n    term = query.strip().casefold()\n    return [note for note in notes if term in note.casefold()]\n\nif __name__ == "__main__":\n    print(search_notes(["Coastal walk", "Morning coffee"], "coast"))\n',
    "test_search.py": 'import unittest\nfrom search import search_notes\n\nclass SearchTest(unittest.TestCase):\n    def test_empty_query(self):\n        self.assertEqual(search_notes(["Coastal walk"], ""), [])\n\n    def test_title_match(self):\n        self.assertEqual(search_notes(["Coastal walk", "Morning coffee"], "COAST"), ["Coastal walk"])\n',
    "README.md": "# Fieldnotes\n\nSearch notes by title. Run the tests to explore the sample fix.\n",
    "index.html": '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{font:20px Georgia;background:#f7efe0;color:#2b2924;padding:28px}input{box-sizing:border-box;font:inherit;width:100%;padding:12px;border:1px solid #b5a78f;background:transparent;border-radius:9px}li{padding:10px 0}</style><h1>Fieldnotes</h1><label>Search notes <input id="query" placeholder="Try coast"></label><ul id="notes"><li>Coastal walk</li><li>Morning coffee</li></ul><script>query.oninput=()=>{for(const note of notes.children)note.hidden=!note.textContent.toLowerCase().includes(query.value.toLowerCase())}</script>'
};
function readState() {
    try { const saved = JSON.parse(localStorage.getItem("codex-v1")); if (saved?.projects?.length) return saved; } catch {}
    return {projects:[{name:"Fieldnotes",files:{...initialFiles},instructions:"",threads:[[]],thread:0}], active:0, draft:"", effort:"Medium", layout:"Software engineering", font:14};
}
const state = readState();
const includedEndpoint = document.querySelector('meta[name="codex-backend"]').content;
if (state.endpoint === undefined && includedEndpoint) state.endpoint = includedEndpoint;

function parseEndpoint(value) {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
        throw Error("Enter an HTTPS backend URL without credentials, query parameters or a fragment.");
    }
    return url.href.replace(/\/+$/, "");
}

const project = () => state.projects[state.active];
const messages = () => project().threads[project().thread];
let saveTimer;
function scheduleSave() {
    clearTimeout(saveTimer);
    const indicator = $("saved");
    if (indicator?.textContent === "Saved locally") indicator.textContent = "Saving…";
    saveTimer = setTimeout(persist, 240);
}
document.addEventListener("visibilitychange", () => {
    if (document.hidden && saveTimer) persist();
});
window.addEventListener("pagehide", () => { if (saveTimer) persist(); });
function persist() {
    clearTimeout(saveTimer);
    saveTimer = null;
    const indicator = $("saved");
    try {
        localStorage.setItem("codex-v1", JSON.stringify(state));
        if (indicator) indicator.textContent = "Saved locally";
    } catch {
        if (indicator) indicator.textContent = "Save failed";
        notice("Local save failed. Export your project before leaving.");
    }
}
let route = "Chat", filename = "search.py", patch = null, undo = null, run = null, output = "", outcome = "", traces = [], traceIndex = 0, toastTimer, attachment = null;
let editor, model, backendRequest;
const device = window.CodexDevice;
const dialog = $("overlay");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const mark = '<span class="wordmark" aria-hidden="true">[·]</span>';
const workspaceViews = [
    ["Chat", "clock"], ["Files", "folder"], ["Editor", "code"], ["Terminal", "terminal"]
];
const secondaryViews = ["Debug", "Review", "Preview"];
$("projectbar").innerHTML = workspaceViews.map(([view, symbol]) =>
    '<button data-do="route:'+view+'">'+icon(symbol)+'<span>'+view+'</span></button>'
).join("")+'<button data-do="workspace-tools" id="workspaceTools">'+icon("plug")+'<span>More</span></button>';
let closeTimer;
let displayedRoute;
let chatScroll = 0;
let currentThread;
let currentMessageCount;
const editorPositions = new Map();
const row = (label, action, symbol, detail="", more="›") => '<button class="bound" data-do="'+action+'">'+(symbol?icon(symbol):'')+'<span class="spacer">'+escapeHtml(label)+(detail?'<small>'+escapeHtml(detail)+'</small>':'')+'</span><span class="muted">'+escapeHtml(more)+'</span></button>';
const button = (label, action, primary=false) => '<button class="'+(primary?"primary":"outline")+'" data-do="'+action+'">'+escapeHtml(label)+'</button>';
function notice(message) {
    $("toast").textContent = message; $("toast").hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").hidden = true, 3500);
}
function sheet(title, content, drawer=false) {
    clearTimeout(closeTimer);
    dialog.classList.remove("is-exiting");
    dialog.classList.toggle("drawer", drawer);
    $("panel").innerHTML = '<div class="handle"></div><div class="topline"><h1>'+escapeHtml(title)+'</h1><button class="icon" data-do="close" aria-label="Close">'+icon("close")+'</button></div>'+content;
    if (!dialog.open) {
        dialog.classList.add("is-entering");
        dialog.showModal();
    }
    dialog.scrollTop = 0;
}
function close() {
    if (!dialog.open || dialog.classList.contains("is-exiting")) return;
    if (reduceMotion.matches) {
        dialog.close();
        return;
    }
    dialog.classList.remove("is-entering");
    dialog.classList.add("is-exiting");
    closeTimer = setTimeout(() => {
        dialog.close();
        dialog.classList.remove("is-exiting");
    }, 150);
}
dialog.addEventListener("cancel", event => {
    event.preventDefault();
    close();
});
dialog.addEventListener("click", event => {
    if (event.target === dialog) {
        const box = dialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right ||
            event.clientY < box.top || event.clientY > box.bottom) close();
    }
});
function selectRoute(next) { close(); route = next; render(); }
function home() {
    const activeProject = project();
    const fileCount = Object.keys(activeProject.files).length;
    const noun = fileCount === 1 ? "file" : "files";
    const openLabel = activeProject.name === "Fieldnotes" ? "Open sample project" : "Open project files";
    const latestChat = activeProject.threads.reduce((last,thread,index) => thread.length ? index : last,-1);
    const quickAction = latestChat >= 0
        ? row("Resume conversation","thread:"+latestChat,"clock",activeProject.threads[latestChat][0].prompt.slice(0,46))
        : row("Try a sample fix","sample-prompt","code","Review an edit and run Python tests");
    return '<div class="hero"><div class="home-intro"><h1>What are we<br> building?</h1></div>'+
        '<section class="home-project"><div class="topline"><h2>Workspace</h2>'+
        '<button class="text-action" data-do="projects">Switch project</button></div>'+
        '<button class="workspace-feature" data-do="route:Files" aria-label="'+openLabel+'">'+
        '<span class="feature-icon">'+icon("folder")+'</span><span class="feature-copy"><strong>'+
        escapeHtml(activeProject.name)+'</strong><small>'+fileCount+' '+noun+' · On this phone</small></span>'+
        '<span class="feature-arrow" aria-hidden="true">↗</span></button>'+
        '<div class="list quick-actions">'+quickAction+row("Create project","create","plus")+'</div></section></div>';
}
function render() {
    const page = $("screen");
    const changedView = displayedRoute !== route;
    if (changedView && displayedRoute === "Chat") chatScroll = page.scrollTop;
    if (changedView && displayedRoute === "Editor") rememberEditorPosition();
    displayedRoute = route;
    $("projectbar").hidden = route === "Chat" && !messages().length;
    for (const tab of $("projectbar").children) {
        const active = tab.dataset.do === "route:" + route ||
            (tab.id === "workspaceTools" && secondaryViews.includes(route));
        tab.classList.toggle("selected", active);
        if (active) tab.setAttribute("aria-current", "page");
        else tab.removeAttribute("aria-current");
    }
    $("workspaceTools").querySelector("span").textContent = secondaryViews.includes(route) ? route : "More";
    $("composer").hidden = route !== "Chat";
    $("editor").hidden = route !== "Editor";
    $("screen").hidden = route === "Editor";
    $("projectChip").innerHTML = icon("folder")+' <span>'+escapeHtml(project().name)+'</span><span aria-hidden="true">⌄</span>';
    $("modelChip").innerHTML = '<span class="status-dot" aria-hidden="true"></span><span>'+
        (state.backendToken ? "Cloud AI" : state.endpoint ? "Sign in to AI" : "Local mode")+'</span><span aria-hidden="true">⌄</span>';
    $("attachments").textContent = attachment ? attachment.name : "";
    $("send").innerHTML = backendRequest ? "■" : icon("send");
    $("send").setAttribute("aria-label", backendRequest ? "Stop response" : "Send message");
    resizePrompt();
    if (changedView) {
        const selected = $("projectbar").querySelector(".selected");
        if (selected && !$("projectbar").hidden) selected.scrollIntoView({block:"nearest",inline:"nearest"});
        page.classList.remove("view-enter");
        requestAnimationFrame(() => page.classList.add("view-enter"));
    }
    if (route === "Editor") { openEditor(); return; }
    if (changedView) page.scrollTop = 0;
    if (route === "Chat") {
        const thread = messages();
        const previousScroll = changedView ? chatScroll : page.scrollTop;
        const followLatest = currentThread !== thread || currentMessageCount !== thread.length ||
            (!changedView && page.scrollHeight - page.clientHeight - previousScroll < 60);
        page.innerHTML = thread.length
            ? thread.map((message, index) => {
                const pending = backendRequest && index === thread.length - 1;
                return '<article class="message"><div class="bubble">'+escapeHtml(message.prompt)+
                    '</div><div class="message-label">'+mark+' Codex AI</div><p class="reply'+(pending?' pending':'')+'">'+
                    escapeHtml(message.reply)+'</p>'+(message.review?button("Review edit","route:Review"):"")+'</article>';
            }).join("")
            : home();
        page.scrollTop = !thread.length ? 0 : followLatest ? page.scrollHeight : previousScroll;
        currentThread = thread;
        currentMessageCount = thread.length;
    }
    if (route === "Files") {
        page.innerHTML = '<div class="topline"><h1>'+escapeHtml(project().name)+'</h1>'+button("+ File","newfile")+'</div><input id="findFiles" placeholder="Search files" aria-label="Search files"><div class="list file-list" id="fileList"></div><div class="row">'+button("Import","import")+button("Export ZIP","export")+'</div>';
        const showFiles = () => $("fileList").innerHTML = Object.keys(project().files).sort().filter(path=>path.toLowerCase().includes($("findFiles").value.toLowerCase())).map(path=>row(path,"file:"+encodeURIComponent(path),"file")).join("");
        $("findFiles").oninput = showFiles; showFiles();
    }
    if (route === "Terminal") {
        page.innerHTML = '<h1>Terminal</h1><p class="muted">On-device Python · '+escapeHtml(project().name)+'</p><form id="command"><input id="commandText" aria-label="Python command" placeholder="python search.py or python -m unittest"></form><div class="row">'+button("Run file","run",true)+button("Run tests","tests")+(run?button("Stop","stop"):"")+'</div><div class="card"><div class="terminal-heading">'+icon("terminal")+' Output <span class="terminal-status '+(run?"pending":outcome==="Completed successfully"?"green":outcome==="Failed"?"red":"muted")+'">'+escapeHtml(outcome||"Idle")+'</span></div><pre id="terminalLog" aria-live="polite">'+escapeHtml(output||"Ready.")+'</pre></div>';
        $("command").onsubmit = event => {
            event.preventDefault();
            const command = $("commandText").value.trim();
            if (command === "python -m unittest") start("tests");
            else if (command.startsWith("python ") && Object.hasOwn(project().files,command.slice(7))) { filename = command.slice(7); start("run"); }
            else if (command === "clear") { output=""; render(); }
            else notice("Use python <file.py>, python -m unittest, or clear.");
        };
    }
    if (route === "Debug") {
        const frame = traces[traceIndex];
        page.innerHTML = '<h1>Debug trace</h1><p class="muted">Record Python execution and inspect variables at each step.</p><div class="row">'+button("Record trace","trace",true)+(run?button("Stop","stop"):"")+'</div>'+
            (frame?'<div class="card"><h2>'+escapeHtml(frame.file)+':'+frame.line+'</h2><pre>'+escapeHtml((project().files[frame.file]||"").split("\n")[frame.line-1])+'</pre></div><h2>Variables</h2><div class="card"><pre>'+escapeHtml(JSON.stringify(frame.values,null,2))+'</pre></div><div class="row">'+button("Previous","prevtrace")+button("Step forward","nexttrace")+'<small>'+(traceIndex+1)+' / '+traces.length+'</small></div>':'<div class="card muted">Run a Python file to record up to 100 steps.</div>');
    }
    if (route === "Review") {
        page.innerHTML = '<h1>Review changes</h1>'+(patch?'<div class="card"><h2>'+escapeHtml(patch.path)+'</h2><pre>'+diff(patch.before,patch.after)+'</pre></div><div class="row">'+button("Apply & test","apply",true)+button("Dismiss","dismiss")+'</div>':'<p class="muted">No pending edits.</p>')+
            (undo?button("Undo last edit","undo"):"")+(outcome?'<div class="card"><h2>Last run</h2><p>'+escapeHtml(outcome)+'</p><pre>'+escapeHtml(output)+'</pre></div>':"");
    }
    if (route === "Preview") {
        const html = project().files["index.html"];
        page.innerHTML = '<div class="topline"><h1>Preview</h1>'+button("Back to chat","route:Chat")+'</div>'+(html?'<iframe title="Project preview" class="preview" sandbox="allow-scripts" src="/preview.html"></iframe>':'<p class="muted">Add an index.html file to preview a project.</p>');
        const frame = page.querySelector("iframe");
        if (frame) frame.onload = () => frame.contentWindow.postMessage({type:"preview",html},"*");
    }
}
function diff(before,after) {
    const oldLines=before.split("\n"), newLines=after.split("\n");
    let prefix=0, suffix=0;
    while(prefix<oldLines.length && prefix<newLines.length && oldLines[prefix]===newLines[prefix]) prefix++;
    while(suffix<oldLines.length-prefix && suffix<newLines.length-prefix && oldLines.at(-1-suffix)===newLines.at(-1-suffix)) suffix++;
    return oldLines.slice(Math.max(0,prefix-2),prefix).map(escapeHtml).join("\n")+"\n"+
        oldLines.slice(prefix,oldLines.length-suffix).map(line=>'<span class="diff-del">− '+escapeHtml(line)+'</span>').join("")+
        newLines.slice(prefix,newLines.length-suffix).map(line=>'<span class="diff-add">+ '+escapeHtml(line)+'</span>').join("")+
        newLines.slice(newLines.length-suffix,newLines.length-suffix+2).map(escapeHtml).join("\n");
}
function rememberEditorPosition() {
    if (editor?.getModel()) editorPositions.set(editor.getModel().uri.toString(), editor.saveViewState());
}
const language = path => ({py:"python",js:"javascript",ts:"typescript",html:"html",css:"css",json:"json",md:"markdown"})[path.split(".").pop()] || "plaintext";
function openEditor() {
    if (!Object.hasOwn(project().files,filename)) filename=Object.keys(project().files)[0];
    $("filetab").innerHTML = '<span>'+escapeHtml(filename || "No file selected")+'</span>'+
        (filename?'<span class="saved" id="saved">Saved locally</span>':"");
    $("keys").innerHTML = ["Tab","←","→","{","}","Run"].map(key=>button(key,"key:"+key)).join("");
    $("fallback").hidden = Boolean(editor) || !filename;
    $("monaco").hidden = !editor || !filename;
    if (!filename) return;
    if (!editor) {
        $("fallback").value = project().files[filename];
        $("fallback").oninput = () => { project().files[filename] = $("fallback").value; scheduleSave(); };
        loadEditor();
        return;
    }
    const key = state.active + "/" + filename;
    const uri = monaco.Uri.parse("inmemory://workspace/"+encodeURI(key));
    model = monaco.editor.getModel(uri) || monaco.editor.createModel(project().files[filename],language(filename),uri);
    if (editor.getModel() !== model) {
        rememberEditorPosition();
        editor.setModel(model);
        const position = editorPositions.get(uri.toString());
        if (position) editor.restoreViewState(position);
    }
    if (model.getValue() !== project().files[filename]) model.setValue(project().files[filename]);
    editor.layout();
}
let editorLoading = false;
function loadEditor() {
    if (!window.require || editorLoading) return;
    editorLoading = true;
    require.config({paths:{vs:"vs"}});
    require(["vs/editor/editor.main"], () => {
        monaco.editor.defineTheme("codex-night", {
            base: "vs-dark", inherit: true, rules: [],
            colors: {
                "editor.background": "#131311", "editor.foreground": "#f0e7d9",
                "editorLineNumber.foreground": "#a9a095", "editor.lineHighlightBackground": "#24211b",
                "editor.selectionBackground": "#4f3829", "editorCursor.foreground": "#ffc6a0"
            }
        });
        const transferFocus = document.activeElement === $("fallback");
        editor = monaco.editor.create($("monaco"), {model:null,theme:"codex-night",fontSize:state.font,minimap:{enabled:false},wordWrap:"on",automaticLayout:true,scrollBeyondLastLine:false,lineNumbersMinChars:3,quickSuggestions:false});
        editor.onDidLayoutChange(() => {
            const position = editor.getPosition();
            if (position && editor.hasTextFocus()) editor.revealPositionInCenterIfOutsideViewport(position);
        });
        editor.onDidChangeModelContent(() => {
            if (route === "Editor" && filename) {
                project().files[filename] = editor.getValue();
                scheduleSave();
            }
        });
        if (route === "Editor") {
            openEditor();
            if (transferFocus) editor.focus();
        }
    });
}

let terminalFrame = 0;
function start(mode) {
    if (run) { notice("A command is already running."); return; }
    const entry = filename?.endsWith(".py") ? filename : Object.keys(project().files).find(file=>file.endsWith(".py") && !file.startsWith("test"));
    if (mode !== "tests" && !entry) { notice("Open a Python file first."); return; }
    traces=[]; traceIndex=0; outcome="Running";
    output="$ "+(mode==="tests"?"python -m unittest":"python "+entry)+"\n";
    route=mode==="trace"?"Debug":"Terminal";
    const worker = new Worker("python-worker.js");
    const timer = setTimeout(()=>finish("Stopped after 35 seconds"),35000);
    run={worker,timer,mode};
    worker.onmessage=({data})=>{
        if (data.type==="trace") { traces.push(data); return; }
        if(data.type==="done") { finish(data.ok?"Completed successfully":"Failed"); return; }
        output += data.text+"\n";
        if (output.length>75000) output=output.slice(-75000);
        if (!terminalFrame) terminalFrame = requestAnimationFrame(() => {
            terminalFrame = 0;
            if ($("terminalLog")) $("terminalLog").textContent = output;
        });
    };
    worker.onerror=()=>finish("Python runtime could not start");
    worker.postMessage({mode,file:entry,files:project().files});
    render();
}
function finish(status) {
    if (!run) return;
    run.worker.terminate();clearTimeout(run.timer);run=null;
    outcome=status;output+="\n"+status+"\n";render();
}
function validPath(path) {
    return path.length<=240 && path.split("/").every(segment=>segment && ![".","..","__proto__","constructor","prototype"].includes(segment) && /^[\w. -]+$/.test(segment));
}
function fileChoice() { close(); if(device) device.pickFile(); else $("picker").click(); }
async function importBytes(name, data) {
    try {
        if (/\.zip$/i.test(name)) {
            let size=0, count=0;
            const unpacked=fflate.unzipSync(data,{filter:file=>{
                if(file.name.endsWith("/")) return false;
                size+=file.originalSize;count++;
                if(size>2_000_000 || count>120) throw Error("ZIP exceeds the local workspace limit.");
                return validPath(file.name);
            }});
            const files=Object.fromEntries(Object.entries(unpacked).map(([path,bytes])=>[path,fflate.strFromU8(bytes)]));
            if(!Object.keys(files).length) throw Error("No supported files in this ZIP.");
            addProject(name.replace(/\.zip$/i,""),files);
        } else if (/\.(png|jpe?g|webp)$/i.test(name)) {
            attachment={name}; notice("Screenshot selected. Local mode can use its filename only."); render();
        } else {
            if (!validPath(name) || data.includes(0)) throw Error("Choose a text source file or project ZIP.");
            if (Object.hasOwn(project().files,name)) throw Error("A file with this name already exists.");
            project().files[name]=new TextDecoder("utf-8",{fatal:true}).decode(data);
            persist();selectRoute("Files");
        }
    } catch(error) { notice(error.message); }
}
window.codexImport=(name,encoded)=>importBytes(name,Uint8Array.from(atob(encoded),character=>character.charCodeAt(0)));
$("picker").onchange=async event=>{const file=event.target.files[0];if(file) await importBytes(file.name,new Uint8Array(await file.arrayBuffer()));event.target.value="";};
window.codexDeviceResult=(type,message)=>{if(type==="voice"){ $("prompt").value=message;state.draft=message;resizePrompt();persist(); }else notice(message);};
function exportZip() {
    const zip=fflate.zipSync(Object.fromEntries(Object.entries(project().files).map(([path,content])=>[path,fflate.strToU8(content)])));
    const name=project().name.replace(/[^a-z0-9_-]/gi,"-")+".zip";
    if(device) {
        let binary="";for(let i=0;i<zip.length;i+=8192) binary+=String.fromCharCode(...zip.subarray(i,i+8192));
        device.exportZip(name,btoa(binary));
    } else {
        const url=URL.createObjectURL(new Blob([zip],{type:"application/zip"}));
        const link=document.createElement("a");link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
}
function addProject(name,files) {
    state.projects.push({name,files,threads:[[]],thread:0,instructions:""});
    state.active=state.projects.length-1;state.draft="";$("prompt").value="";patch=null;undo=null;output="";outcome="";traces=[];persist();selectRoute("Files");
}
function proposeExample() {
    const before=project().files["search.py"];
    const line="    term = query.strip().casefold()\n";
    if(!before?.includes(line) || before.includes("    if not term:")) return false;
    patch={path:"search.py",before,after:before.replace(line,line+"    if not term:\n        return []\n")};
    return true;
}
async function submit() {
    if (backendRequest) { backendRequest.abort(); return; }
    const prompt=$("prompt").value.trim();if(!prompt)return;
    if (state.endpoint && !state.backendToken) {
        accountSheet();
        return;
    }
    $("prompt").value="";state.draft="";
    const entry={prompt:prompt+(attachment?"\nAttachment: "+attachment.name:""),reply:""};attachment=null;
    const activeProject=project(); messages().push(entry);
    if (!state.endpoint) {
        if (/\b(fix|empty|blank|search)\b/i.test(prompt) && proposeExample()) {
            entry.reply="I prepared a local sample edit for empty search queries. Review the two added lines, then apply the edit and run the tests.";
            entry.review=true;
        } else entry.reply="You’re in local workspace mode. You can edit files, run Python, and export projects. Connect an AI backend in Settings for model-powered answers.";
        persist();render();return;
    }
    const request=new AbortController(); backendRequest=request;entry.reply="Waiting for the AI backend…";render();
    try {
        const response=await fetch(state.endpoint+"/chat",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+(state.backendToken||"")},body:JSON.stringify({prompt,effort:state.effort,instructions:activeProject.instructions,files:activeProject.files}),signal:request.signal});
        if (response.status === 401) {
            delete state.backendToken;
            delete state.account;
            throw Error("Your AI session expired. Sign in with Google and try again.");
        }
        if (response.status === 503) throw Error("The backend's Google Cloud configuration is incomplete.");
        if(!response.ok) throw Error("Backend returned HTTP "+response.status);
        const data=await response.json();
        if(typeof data.reply!=="string") throw Error("Invalid backend response.");
        entry.reply=data.reply;
        if(data.edit && project()===activeProject){
            const {path,before,after}=data.edit;
            if(typeof path==="string"&&validPath(path)&&typeof after==="string"&&activeProject.files[path]===before){
                patch={path,before,after};entry.review=true;
            }
        }
    } catch(error) { entry.reply=error.name==="AbortError"?"Request stopped.":"Could not get a reply. "+error.message; }
    finally { backendRequest=null;persist();render(); }
}
function menu() {
    const activity = project().threads.map((thread,index) => ({thread,index})).reverse();
    sheet("Codex AI",'<div class="list drawer-nav">'+row("New conversation","newchat","plus")+
          row("Projects","projects","folder")+row("Automations","automations","clock")+
          row("Plugins & skills","plugins","plug")+'</div><h2>Conversations</h2>'+
          '<input id="historySearch" type="search" placeholder="Search conversations" aria-label="Search conversations">'+
          '<div class="list" id="historyList"></div><div class="list drawer-footer">'+row("Settings","settings","gear")+'</div>',true);
    const search = $("historySearch");
    search.oninput = () => {
        const query = search.value.trim().toLowerCase();
        const found = activity.filter(({thread}) => (thread[0]?.prompt || "New conversation").toLowerCase().includes(query));
        $("historyList").innerHTML = found.length
            ? found.map(({thread,index}) => row(thread[0]?.prompt.slice(0,56) || "New conversation",
                "thread:"+index,"clock",index===project().thread?"Current conversation":"")).join("")
            : '<p class="muted">No matching conversations.</p>';
    };
    search.oninput();

}
let signIn;
async function googleSignIn() {
    if (!state.endpoint) { backendSheet(); return; }
    if (signIn) { notice("A sign-in is already in progress."); return; }
    const endpoint = state.endpoint;
    const request = new AbortController();
    signIn = request;
    try {
        const start = await fetch(endpoint+"/auth/start",{method:"POST",signal:request.signal});
        if (start.status === 503) throw Error("The backend operator needs to configure Google OAuth.");
        if (!start.ok) throw Error("Google sign-in is unavailable on this backend.");
        const {url,state:loginState,proof} = await start.json();
        const target = new URL(url);
        if (target.origin!=="https://accounts.google.com" || target.pathname!=="/o/oauth2/v2/auth") throw Error("Invalid Google sign-in URL.");
        if (device) device.openGoogleSignIn(url); else window.open(url,"_blank","noopener,noreferrer");
        notice("Complete Google sign-in in your browser.");
        const deadline=Date.now()+300000;
        while(Date.now()<deadline && !request.signal.aborted) {
            await new Promise(resolve=>setTimeout(resolve,2500));
            const poll=await fetch(endpoint+"/auth/poll",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({state:loginState,proof}),signal:request.signal});
            if (!poll.ok) throw Error("Google sign-in expired or this account lacks access.");
            const result=await poll.json();
            if(!result.pending && result.token && state.endpoint===endpoint){
                state.backendToken=result.token;state.account=result.account;
                persist();settings();render();notice("Signed in with Google.");return;
            }
        }
        if(!request.signal.aborted) notice("Sign-in timed out.");
    } catch(error) { if (error.name!=="AbortError") notice(error.message); }
    finally { signIn=null; }
}
function signOut() {
    signIn?.abort();
    if(state.endpoint && state.backendToken) fetch(state.endpoint+"/auth/revoke",{method:"POST",headers:{"Authorization":"Bearer "+state.backendToken}}).catch(()=>{});
    delete state.backendToken;delete state.account;persist();settings();render();
}
function accountSheet() {
    const description = state.endpoint
        ? "Your Google account signs you into Codex AI. This workspace uses the operator’s Google Cloud project for model requests."
        : "Google sign-in needs a hosted Codex AI backend. Connect your workspace to get started.";
    sheet("AI account", '<p>'+description+'</p>'+
        (state.backendToken ? '<p class="muted">'+escapeHtml(state.account || "Private backend session")+'</p>'+
            button("Sign out","signout") : button(state.endpoint ? "Continue with Google" : "Connect backend",
                state.endpoint ? "google" : "backend",true))+
        '<div class="list">'+row("Backend settings","backend","cloud")+'</div>');
}
function backendSheet() {
    sheet("AI backend",form("Save connection",input("HTTPS backend URL","endpoint",state.endpoint)+
        '<p class="muted">After saving your backend URL, sign in with Google. Your backend manages model credentials.</p>',"backend")+
        '<details><summary>Private backend access</summary>'+
        form("Save private token",input("Private connection token","token","","password"),"backend-token")+'</details>');
}
function settings() {
    sheet("Settings",'<div class="list">'+row("AI backend","backend","cloud",state.endpoint?"Configured":"Local workspace")+(state.account?row("Sign out","signout","close",state.account):row("Continue with Google","google","cloud"))+row("Appearance & editor","appearance","gear")+row("Project instructions","instructions","file")+row("Export ZIP","export","folder")+row("Keyboard & voice","keyboard","mic")+'</div>');
}
function form(label,fields,action) { return '<form id="sheetForm" data-action="'+action+'">'+fields+'<button type="submit" class="primary full">'+label+'</button></form>'; }
function input(label,name,value="",type="text") {return '<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+escapeHtml(value)+'"></label>';}
function act(action) {
    const [name,...rest]=action.split(":");const arg=rest.join(":");
    switch(name) {
    case "close":close();break;
    case "menu":menu();break;
    case "route":if(arg==="Preview" && device && project().files["index.html"]){close();device.openPreview(project().files["index.html"]);break;}selectRoute(arg);break;
    case "newchat":if(messages().length){project().thread=project().threads.push([])-1;}state.draft="";$("prompt").value="";persist();selectRoute("Chat");break;
    case "thread":project().thread=Number(arg);persist();selectRoute("Chat");break;
    case "projects":sheet("Choose a project",'<div class="list">'+state.projects.map((item,index)=>row(item.name,"project:"+index,"folder",index===state.active?"Current project":"")).join("")+row("New project","create","plus")+row("Import ZIP","import","folder")+'</div>');break;
    case "project":
        if(run||backendRequest){notice("Stop the active task before switching projects.");break;}
        state.active=Number(arg);patch=null;undo=null;output="";outcome="";traces=[];filename="";persist();selectRoute("Chat");break;
    case "create":sheet("New project",form("Create project",input("Project name","name")+'<label>Template<select name="template"><option>Python</option><option>Web</option><option>Empty</option></select></label>',"create"));break;
    case "newfile":sheet("New file",form("Create file",input("Path","path","main.py"),"newfile"));break;
    case "file":filename=decodeURIComponent(arg);selectRoute("Editor");break;
    case "sample-prompt":
        $("prompt").value = "Fix empty search queries";
        $("prompt").oninput();
        $("prompt").focus();
        break;
    case "workspace-tools":
        sheet("Workspace tools",'<div class="list">'+row("Debug trace","route:Debug","code")+
            row("Review changes","route:Review","file")+row("HTML preview","route:Preview","cloud")+
            row("Export ZIP","export","folder")+'</div>');
        break;
    case "tools":sheet("Add context",'<div class="list">'+row("Import file or image","import","file")+row("Dictate a message","mic","mic")+row("Mention project file","mention","folder")+row("Run project tests","tests","terminal")+row("Review sample fix","example","code")+'</div>');break;
    case "mention":sheet("Mention a file",'<div class="list">'+Object.keys(project().files).map(path=>row(path,"insert:"+encodeURIComponent(path),"file")).join("")+'</div>');break;
    case "insert":close();$("prompt").value+=" @"+decodeURIComponent(arg)+" ";$("prompt").oninput();setTimeout(() => $("prompt").focus(), reduceMotion.matches ? 0 : 155);break;
    case "mic":close();if(device)device.dictate();else notice("Dictation is available in the Android app.");break;
    case "models":if(!state.backendToken){accountSheet();break;}sheet("Model & effort",form("Done",'<p class="muted">'+(state.endpoint?"The backend selects the available model.":"Local mode uses the bundled project sample.")+'</p><label>Thinking effort<select name="effort">'+["Low","Medium","High","Extra high"].map(value=>'<option '+(state.effort===value?"selected":"")+'>'+value+'</option>').join("")+'</select></label>',"models")+'<div class="list">'+row("Usage","usage","clock")+row("Connect AI backend","backend","cloud")+'</div>');break;
    case "usage":sheet("Usage",'<div class="card"><p>Local Python does not use a model allowance.</p><p class="muted">Cloud quotas and reset times are managed by your backend provider.</p></div>');break;
    case "settings":settings();break;
    case "google":googleSignIn();break;
    case "signout":signOut();break;
    case "backend":backendSheet();break;
    case "appearance":sheet("Appearance & editor",form("Save preferences",'<label>Layout<select name="layout"><option>Software engineering</option><option '+(state.layout==="Knowledge work"?"selected":"")+'>Knowledge work</option></select></label>'+input("Code size","font",state.font,"number"),"appearance"));break;
    case "instructions":sheet("Project instructions",form("Save instructions",'<label>Instructions<textarea class="field" name="instructions">'+escapeHtml(project().instructions)+'</textarea></label>',"instructions"));break;
    case "keyboard":sheet("Keyboard & voice",'<p>Use the editor toolbar for Tab, arrows and braces. Press Ctrl+Enter to send a message with a physical keyboard.</p>'+button("Dictate","mic"));break;
    case "automations":sheet("Automations",'<div class="card"><h2>Project test runner</h2><p class="muted">Run tests on demand in the local workspace. Scheduled runs require a hosted scheduler.</p>'+button("Run tests","tests",true)+'</div>');break;
    case "plugins":sheet("Plugins & skills",'<div class="list">'+row("Monaco editor","route:Editor","code","Bundled")+row("Python runtime","route:Terminal","terminal","Bundled")+row("ZIP import & export","projects","folder","Bundled")+row("AI backend","backend","cloud","Configure connection")+'</div>');break;
    case "key":
        if(arg==="Run"){start("run");break;}
        if(editor&&model){
            if(arg==="←"||arg==="→") editor.trigger("toolbar",arg==="←"?"cursorLeft":"cursorRight",null);
            else editor.trigger("toolbar","type",{text:arg==="Tab"?"    ":arg});
            editor.focus();
        } else {
            const field=$("fallback"),position=field.selectionStart;
            if(arg==="←"||arg==="→")field.setSelectionRange(Math.max(0,position+(arg==="←"?-1:1)),Math.max(0,position+(arg==="←"?-1:1)));
            else field.setRangeText(arg==="Tab"?"    ":arg,position,field.selectionEnd,"end");
            field.focus();field.oninput();
        }break;
    case "import":fileChoice();break;
    case "export":close();exportZip();break;
    case "run":case "tests":case "trace":close();start(name);break;
    case "stop":finish("Stopped");break;
    case "prevtrace":traceIndex=Math.max(0,traceIndex-1);render();break;
    case "nexttrace":traceIndex=Math.min(traces.length-1,traceIndex+1);render();break;
    case "example":if(proposeExample())selectRoute("Review");else notice("The sample edit is already applied or unavailable.");break;
    case "apply":
        if(run){notice("Stop the active command first.");break;}
        if(!patch||project().files[patch.path]!==patch.before){notice("The file changed. Review a fresh proposal.");break;}
        project().files[patch.path]=patch.after;undo=patch;filename=patch.path;patch=null;persist();start("tests");break;
    case "dismiss":patch=null;render();break;
    case "undo":
        if(!undo||project().files[undo.path]!==undo.after){notice("The file has newer changes.");break;}
        project().files[undo.path]=undo.before;undo=null;persist();render();break;
    }
}
document.addEventListener("click",event=>{const button=event.target.closest("[data-do]");if(button){event.preventDefault();act(button.dataset.do);}});
dialog.addEventListener("submit",event=>{
    event.preventDefault();
    const data=new FormData(event.target);
    switch(event.target.dataset.action){
    case "create":{
        const name=data.get("name").trim();
        if(!name||name.length>64){notice("Enter a project name of up to 64 characters.");return;}
        const template=data.get("template");
        addProject(name,template==="Python"?{"main.py":'print("Hello from Codex AI")\n'}:template==="Web"?{"index.html":"<h1>"+escapeHtml(name)+"</h1>"}:{});
        return;
    }
    case "newfile":{
        const path=data.get("path").trim();
        if(!validPath(path)||Object.hasOwn(project().files,path)){notice("Enter a new relative file path.");return;}
        project().files[path]="";filename=path;persist();selectRoute("Editor");return;
    }
    case "models":state.effort=data.get("effort");break;
    case "backend":{
        const value = data.get("endpoint").trim();
        let endpoint = "";
        try { if (value) endpoint = parseEndpoint(value); }
        catch (error) { notice(error.message); return; }
        if (state.endpoint !== endpoint) {
            signIn?.abort();
            delete state.account;
            delete state.backendToken;
        }
        state.endpoint = endpoint;
        persist();
        render();
        accountSheet();
        return;
    }
    case "backend-token": {
        if (!state.endpoint) { notice("Save the backend URL first."); return; }
        const token = data.get("token").trim();
        if (!token) { notice("Enter the private backend token."); return; }
        signIn?.abort();
        delete state.account;
        state.backendToken = token;
        persist();
        render();
        accountSheet();
        return;
    }
    case "appearance":state.layout=data.get("layout");state.font=Math.min(26,Math.max(11,Number(data.get("font"))||14));editor?.updateOptions({fontSize:state.font});break;
    case "instructions":project().instructions=data.get("instructions");break;
    }
    persist();close();render();
});
$("composer").onsubmit=event=>{event.preventDefault();submit();};
$("prompt").value=state.draft||"";
let promptFrame = 0;
let viewportFrame = 0;
let visibleHeight = 0;
let followChat = true;
const screen = $("screen");
const composer = $("composer");
const promptField = $("prompt");

function resizePrompt() {
    $("send").disabled = !backendRequest && !promptField.value.trim();
    if (composer.hidden || promptFrame) return;
    promptFrame = requestAnimationFrame(() => {
        promptFrame = 0;
        if (composer.hidden) return;
        const previousTop = promptField.scrollTop;
        const atEnd = document.activeElement === promptField &&
            promptField.selectionEnd === promptField.value.length;
        const limit = visibleHeight < 300 ? 69 : 112;
        promptField.style.height = "auto";
        promptField.style.height = Math.min(limit,promptField.scrollHeight) + "px";
        promptField.scrollTop = atEnd ? promptField.scrollHeight : previousTop;
    });
}

function updateViewport() {
    if (viewportFrame) return;
    viewportFrame = requestAnimationFrame(() => {
        viewportFrame = 0;
        const focused = document.activeElement;
        const viewport = window.visualViewport;
        const height = Math.floor(viewport && Math.abs(viewport.scale - 1) < .02
            ? Math.min(window.innerHeight, viewport.height) : window.innerHeight);
        const changed = height > 0 && height !== visibleHeight;
        const editing = focused?.matches("input,textarea,[contenteditable=true]") ?? false;
        document.body.classList.toggle("is-editing",editing);
        if (!changed) return;
        visibleHeight = height;
        document.body.style.setProperty("--app-height", height + "px");
        document.body.style.setProperty("--prompt-height", (height < 300 ? 69 : 112) + "px");
        document.body.classList.toggle("viewport-compact",height < 540);
        document.body.classList.toggle("viewport-cramped",height < 300);
        resizePrompt();
        if (dialog.open && editing && dialog.contains(focused)) {
            focused.scrollIntoView({block:"nearest",inline:"nearest"});
        }
        if (route === "Chat" && messages().length && followChat) screen.scrollTop = screen.scrollHeight;
    });
}
window.addEventListener("resize", updateViewport, {passive:true});
window.visualViewport?.addEventListener("resize",updateViewport,{passive:true});
document.addEventListener("focusin",updateViewport);
document.addEventListener("focusout",updateViewport);
screen.addEventListener("scroll", () => {
    if (route === "Chat") followChat = screen.scrollHeight - screen.clientHeight - screen.scrollTop < 64;
}, {passive:true});
promptField.oninput = () => {
    state.draft = promptField.value;
    resizePrompt();
    scheduleSave();
};
promptField.onkeydown = event => {
    if (event.key === "Enter" && event.ctrlKey && !event.isComposing) {
        event.preventDefault();
        submit();
    }
};
window.codexBack = () => {
    if (dialog.open) { close(); return true; }
    if (document.activeElement?.matches("input,textarea,[contenteditable=true]")) {
        document.activeElement.blur();
        return true;
    }
    if (route !== "Chat") { selectRoute("Chat"); return true; }
    return false;
};
render();
updateViewport();
