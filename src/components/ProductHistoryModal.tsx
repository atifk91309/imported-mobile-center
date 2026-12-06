import { useEffect, useState } from "react";
import { getProductHistory, getProductHistorySummary, type ProductMovement } from "../lib//db";

type Filter = 'ALL' | 'IN' | 'OUT';

export default function ProductHistoryModal({ productId, productName, onClose }: {
  productId: number;
  productName: string;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('ALL');
  const [rows, setRows] = useState<ProductMovement[]>([]);
  const [summary, setSummary] = useState({ totalIn: 0, totalOut: 0, net: 0 });
  const [loading, setLoading] = useState(true);

  async function load(f: Filter) {
    setLoading(true);
    try {
      const [h, s] = await Promise.all([
        getProductHistory(productId, f),
        getProductHistorySummary(productId),
      ]);
      setRows(h);
      setSummary(s);
    } finally {
      setLoading(false);
    }
  }

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(filter); }, [filter]);

  const btnStyle = (active: boolean): React.CSSProperties => ({
    padding: '6px 14px', borderRadius: 20, border: '1px solid #ddd',
    background: active ? '#111' : '#fff', color: active ? '#fff' : '#111',
    cursor: 'pointer', fontWeight: active ? 700 : 400,
  });

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={onClose}>
      <div style={{ background: '#fff', width: 'min(720px, 95vw)', maxHeight: '85vh', borderRadius: 12, overflow: 'hidden', display: 'flex', flexDirection: 'column' }} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #eee', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h3 style={{ margin: 0 }}>{productName} — Full History</h3>
            <small style={{ color: '#666' }}>Kab aaya, kab gaya, kis ko gaya</small>
          </div>
          <button onClick={onClose} style={{ fontSize: 20, border: 'none', background: 'none', cursor: 'pointer' }}>✕</button>
        </div>

        {/* Summary */}
        <div style={{ display: 'flex', gap: 12, padding: '14px 20px', background: '#f8f8f8' }}>
          <div style={{ flex: 1, background: '#e8f5e9', padding: 12, borderRadius: 8, textAlign: 'center' }}>
            <div style={{ fontSize: 12, color: '#2e7d32' }}>⬆️ TOTAL IN</div>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{summary.totalIn}</div>
          </div>
          <div style={{ flex: 1, background: '#ffebee', padding: 12, borderRadius: 8, textAlign: 'center' }}>
            <div style={{ fontSize: 12, color: '#c62828' }}>⬇️ TOTAL OUT</div>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{summary.totalOut}</div>
          </div>
          <div style={{ flex: 1, background: '#e3f2fd', padding: 12, borderRadius: 8, textAlign: 'center' }}>
            <div style={{ fontSize: 12, color: '#1565c0' }}>📦 BAQI STOCK</div>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{summary.net}</div>
          </div>
        </div>

        {/* Filter */}
        <div style={{ display: 'flex', gap: 8, padding: '12px 20px' }}>
          <button style={btnStyle(filter === 'ALL')} onClick={() => setFilter('ALL')}>Sab</button>
          <button style={btnStyle(filter === 'IN')} onClick={() => setFilter('IN')}>⬆️ Sirf IN</button>
          <button style={btnStyle(filter === 'OUT')} onClick={() => setFilter('OUT')}>⬇️ Sirf OUT</button>
        </div>

        {/* Table */}
        <div style={{ overflowY: 'auto', padding: '0 20px 20px' }}>
          {loading ? <p>Loading...</p> : rows.length === 0 ? <p style={{ textAlign: 'center', color: '#888', padding: 30 }}>Koi History nahi hai</p> : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#f5f5f5' }}>
                  <th style={{ textAlign: 'left', padding: 8 }}>Date</th>
                  <th style={{ padding: 8 }}>IN / OUT</th>
                  <th style={{ padding: 8 }}>Qty</th>
                  <th style={{ padding: 8 }}>Stock After</th>
                  <th style={{ textAlign: 'left', padding: 8 }}>Party / Bill</th>
                  <th style={{ textAlign: 'right', padding: 8 }}>Price</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} style={{ borderBottom: '1px solid #eee' }}>
                    <td style={{ padding: 8 }}>{new Date(r.created_at).toLocaleString()}</td>
                    <td style={{ padding: 8, textAlign: 'center', fontWeight: 700, color: r.type === 'IN' ? 'green' : 'red' }}>
                      {r.type === 'IN' ? '⬆️ IN' : '⬇️ OUT'}
                    </td>
                    <td style={{ padding: 8, textAlign: 'center' }}>{r.type === 'IN' ? '+' : '-'}{r.qty}</td>
                    <td style={{ padding: 8, textAlign: 'center' }}>{r.stock_after} pcs</td>
                    <td style={{ padding: 8 }}>
                      {r.party_name || '-'}
                      {r.bill_no ? <><br /><small>Bill #{r.bill_no}</small></> : null}
                      <br /><small style={{ color: '#888' }}>{r.source} — {r.note}</small>
                    </td>
                    <td style={{ padding: 8, textAlign: 'right' }}>Rs {Number(r.price || 0).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}