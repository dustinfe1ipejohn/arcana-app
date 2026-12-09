export default function Msg({ sp }) {
  if (sp?.ok) return <div className="msg ok" role="status">{sp.ok}</div>;
  if (sp?.err) return <div className="msg err" role="alert">{sp.err}</div>;
  return null;
}
