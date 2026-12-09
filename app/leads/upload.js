'use client';
// Shared by the ticket's "Add files" and the New inquiry form: get upload links, then send each file
// straight to Dropbox with progress, then tell the app what was added.
function put(url, file, onPct) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', url);
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.upload.onprogress = (e) => { if (e.lengthComputable) onPct(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error('upload ' + x.status)));
    x.onerror = () => reject(new Error('network'));
    x.send(file);
  });
}

const post = (body) => fetch('/api/leads/files', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then((r) => r.json()).catch(() => ({ ok: false, error: 'No connection. Check your internet and try again.' }));

export async function uploadFiles(ref, files, onProgress) {
  const r = await post({ op: 'links', ref, files: files.map((f) => ({ name: f.name, size: f.size })) });
  if (!r.ok) throw new Error(r.error);
  const done = [];
  for (let i = 0; i < files.length; i++) {
    onProgress({ i: i + 1, n: files.length, pct: 0 });
    try { await put(r.links[i], files[i], (pct) => onProgress({ i: i + 1, n: files.length, pct })); done.push(files[i].name); } catch {
      await post({ op: 'done', ref, names: done });
      throw new Error(`"${files[i].name}" didn't upload${done.length ? ` (the ${done.length} before it did)` : ''}. Check your connection and try again.`);
    }
  }
  await post({ op: 'done', ref, names: done });
}
