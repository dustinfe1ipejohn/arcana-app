import { redirect } from 'next/navigation';
import { currentUser, people } from '../../lib/auth.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign in · ARCANA' };

const safeNext = (n) => (/^\/(leads|log|dashboard)(\/[\w-]*)*(\?[\w=&%.-]*)?$/.test(String(n || '')) ? String(n) : '/dashboard');

export default async function Login({ searchParams }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  if (await currentUser()) redirect(next);
  const list = people();
  return (
    <main className="login">
      <form method="post" action="/api/login">
        <img src="/logo.svg" alt="ARCANA" />
        <div className="meta">Sign in</div>
        {sp.err && <div className="msg err" role="alert" style={{ marginTop: 0 }}>{sp.err}</div>}
        <input type="hidden" name="next" value={next} />
        <div>
          <span className="meta" style={{ display: 'block', marginBottom: 6 }}>Who are you?</span>
          <div className="pills">
            {list.map((p, i) => (
              <label className="pill" key={p}><input type="radio" name="name" value={p} defaultChecked={i === 0} required /><span>{p}</span></label>
            ))}
          </div>
        </div>
        <div>
          <label className="meta" htmlFor="pw">Password</label>
          <input id="pw" className="fi" type="password" name="password" autoComplete="current-password" required autoFocus />
        </div>
        <button className="btn solid full">Sign in</button>
        <div className="sub">You'll stay signed in on this device for 30 days.</div>
      </form>
    </main>
  );
}
