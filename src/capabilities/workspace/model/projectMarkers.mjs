// Directory names are hints only; native Git/IDEA actions still validate the target.
export function detectProjectMarkers(entries) {
  const hasFile = name => entries.some(e => !e.is_dir && e.name === name);
  const hasDir = name => entries.some(e => e.is_dir && e.name === name);
  const result = [];
  if (hasDir(".idea") || entries.some(e => !e.is_dir && /\.ipr$/i.test(e.name))) result.push("IDEA");
  if (hasDir(".git") || hasFile(".git")) result.push("Git");
  if (hasFile("pom.xml")) result.push("Maven");
  if (hasFile("build.gradle") || hasFile("build.gradle.kts")) result.push("Gradle");
  if (hasFile("package.json")) result.push("Node.js");
  if (hasFile("Cargo.toml")) result.push("Rust");
  if (hasDir(".vscode")) result.push("VS Code");
  if (hasFile("pyproject.toml")) result.push("Python");
  if (hasFile("go.mod")) result.push("Go");
  return result;
}

// Only mounted visible directory rows may request metadata. No recursive
// traversal, file-content access, subprocess, or native permission change.
export function createProjectMarkerIndex(readDir, results, {concurrency=2, cacheLimit=512, queueLimit=128}={}) {
  let epoch = 0, active = 0;
  const jobs = new Map();
  const queue = [];
  function remember(path, entries) {
    results.delete(path);
    results.set(path, entries === null ? null : detectProjectMarkers(entries));
    while (results.size > cacheLimit) results.delete(results.keys().next().value);
  }
  function drain() {
    while (active < concurrency && queue.length) {
      const job = queue.shift();
      if (job.epoch !== epoch || !job.users || jobs.get(job.path) !== job) continue;
      if (results.has(job.path)) { jobs.delete(job.path); continue; }
      job.started = true;
      active++;
      Promise.resolve().then(() => readDir(job.path)).then(
        entries => { if (job.epoch === epoch && job.users && !results.has(job.path)) remember(job.path, entries); },
        () => { if (job.epoch === epoch && job.users && !results.has(job.path)) remember(job.path, null); }
      ).finally(() => {
        active--;
        if (jobs.get(job.path) === job) jobs.delete(job.path);
        drain();
      });
    }
  }
  function request(path) {
    if (!path || results.has(path)) return () => {};
    let job = jobs.get(path);
    if (!job) {
      if (queue.length >= queueLimit) return () => {};
      job = {path, epoch, users:0, started:false};
      jobs.set(path, job);
      queue.push(job);
    }
    job.users++;
    drain();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      job.users--;
      if (!job.users && !job.started && jobs.get(path) === job) {
        jobs.delete(path);
        const i = queue.indexOf(job);
        if (i >= 0) queue.splice(i, 1);
      }
    };
  }
  function invalidate() {
    epoch++;
    jobs.clear();
    queue.length = 0;
    results.clear();
    // In-flight reads still count toward the global concurrency limit.
  }
  return {request, remember, invalidate};
}
