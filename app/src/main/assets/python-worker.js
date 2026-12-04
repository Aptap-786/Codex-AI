self.importScripts("python/pyodide.js");
const runtime = loadPyodide({
    indexURL: "python/",
    stdout: text => self.postMessage({type: "stdout", text}),
    stderr: text => self.postMessage({type: "stderr", text})
});
self.onmessage = async ({data}) => {
    try {
        const python = await runtime;
        python.FS.mkdirTree("/project");
        for (const [path, content] of Object.entries(data.files)) {
            if (!path.split("/").every(segment => segment && segment !== ".." && segment !== ".")) continue;
            const file = "/project/" + path;
            python.FS.mkdirTree(file.slice(0, file.lastIndexOf("/")));
            python.FS.writeFile(file, content);
        }
        python.globals.set("_codex_file", data.file);
        python.globals.set("_codex_mode", data.mode);
        python.globals.set("_codex_test", data.test || "");
        await python.runPythonAsync(`
import os, runpy, sys, unittest, bdb, json
import js
os.chdir("/project")
sys.path.insert(0, "/project")
if _codex_mode == "tests":
    suite = unittest.defaultTestLoader.discover(".", pattern="test*.py")
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    if not result.wasSuccessful() or result.testsRun == 0:
        raise RuntimeError("Tests failed or no tests were discovered.")
elif _codex_mode == "trace":
    class Trace(bdb.Bdb):
        def user_line(self, frame):
            if not frame.f_code.co_filename.startswith("/project/"):
                return
            values = {key: repr(value)[:160] for key, value in frame.f_locals.items()
                      if not key.startswith("__")}
            js.self.postMessage(js.JSON.parse(json.dumps(dict(type="trace", line=frame.f_lineno,
                file=frame.f_code.co_filename[9:], values=values))))
            self.steps += 1
            if self.steps >= 100:
                self.set_quit()
    tracer = Trace()
    tracer.steps = 0
    tracer.runcall(runpy.run_path, "/project/" + _codex_file, run_name="__main__")
else:
    runpy.run_path("/project/" + _codex_file, run_name="__main__")
`);
        self.postMessage({type: "done", ok: true});
    } catch (error) {
        self.postMessage({type: "stderr", text: String(error).trim()});
        self.postMessage({type: "done", ok: false});
    }
};
