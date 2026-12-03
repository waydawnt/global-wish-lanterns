import { useState } from 'react';
import axios from 'axios';
import { API_URL } from '../config';
import { PAPERS, FLAMES } from '../lanternStyles';

const SHAPE_ICONS = { classic: '🏮', lotus: '🪷', orb: '◯', star: '☆', heart: '♡', twin: '💞' };
const swatchOf = (list, id) => list.find(x => x.id === id)?.swatch || '#ccc';

function StyleCell({ style }) {
  if (!style) return <span style={{ color: '#9ca3af' }}>—</span>;
  return (
    <span title={`${style.shape} · ${style.paper} paper · ${style.pattern} · ${style.flame} flame`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
      <span aria-hidden="true">{SHAPE_ICONS[style.shape] || '🏮'}</span>
      <span style={{ width: 14, height: 14, borderRadius: '50%', background: swatchOf(PAPERS, style.paper), border: '1px solid #d1d5db' }} />
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: swatchOf(FLAMES, style.flame) }} />
      {style.pattern && style.pattern !== 'none' && <span style={{ fontSize: 12, color: '#6b7280' }}>{style.pattern}</span>}
    </span>
  );
}

export default function AdminDashboard() {
  const [wishes, setWishes] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [password, setPassword] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");

  const authHeaders = () => ({ 'x-admin-password': password });

  const errorText = (err) => err.response?.data?.error || err.message;

  const fetchWishes = async (e) => {
    if (e) e.preventDefault();
    if (!password) return alert("Please enter the Admin Password.");
    setLoading(true);
    try {
      const res = await axios.get(`${API_URL}/api/wishes`, { headers: authHeaders(), params: query.trim() ? { q: query.trim() } : {} });
      setWishes(res.data);
      setSelectedIds([]);
      setUnlocked(true);
    } catch (err) {
      setUnlocked(false);
      alert("Error: " + errorText(err));
    } finally {
      setLoading(false);
    }
  };

  const featureWish = async (wish) => {
    const clearing = !!wish.featuredAt;
    if (!window.confirm(clearing ? 'Stop showing this as the wish of the night?' : `Make this the wish of the night?

“${wish.message}”`)) return;
    try {
      if (clearing) await axios.delete(`${API_URL}/api/featured`, { headers: authHeaders() });
      else await axios.post(`${API_URL}/api/wishes/${wish._id}/feature`, {}, { headers: authHeaders() });
      const now = new Date().toISOString();
      setWishes(wishes.map(w => ({ ...w, featuredAt: !clearing && w._id === wish._id ? now : undefined })));
    } catch (err) {
      alert("Error: " + errorText(err));
    }
  };

  const toggleSelect = (id) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter(selectedId => selectedId !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === wishes.length && wishes.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(wishes.map(wish => wish._id));
    }
  };

  const handleDelete = async () => {
    if (selectedIds.length === 0) return alert("Please select at least one message to delete.");

    const confirmDelete = window.confirm(`Are you sure you want to delete ${selectedIds.length} messages?`);
    if (!confirmDelete) return;

    try {
      const res = await axios.delete(`${API_URL}/api/wishes/bulk`, {
        headers: authHeaders(),
        data: { ids: selectedIds }
      });

      alert(res.data.message);

      setWishes(wishes.filter(wish => !selectedIds.includes(wish._id)));
      setSelectedIds([]);
    } catch (err) {
      alert("Error: " + errorText(err));
    }
  };

  if (!unlocked) {
    return (
      <div style={styles.page}>
        <div style={styles.container}>
          <h2 style={styles.header}>🧹 Spam Cleanup Dashboard</h2>
          <form style={styles.controls} onSubmit={fetchWishes}>
            <input
              type="password"
              placeholder="Enter Admin Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={styles.input}
              autoFocus
            />
            <button type="submit" style={styles.unlockBtn} disabled={loading}>
              {loading ? "Loading..." : "Unlock"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.page}>
      <div style={styles.container}>
        <h2 style={styles.header}>🧹 Spam Cleanup Dashboard</h2>

        <form style={styles.controls} onSubmit={fetchWishes}>
          <input
            type="search"
            placeholder="Search wishes or names…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={styles.input}
          />
          <button type="submit" style={styles.unlockBtn} disabled={loading}>
            {loading ? "Loading..." : query.trim() ? "Search" : "Refresh"}
          </button>
          <button type="button" onClick={handleDelete} style={styles.deleteBtn}>
            Delete Selected ({selectedIds.length})
          </button>
        </form>
        {wishes.some(w => w.featuredAt) && (
          <p style={styles.featuredNote}>✨ Wish of the night: “{wishes.find(w => w.featuredAt).message}”</p>
        )}
        <div style={styles.tableWrapper}>
          <table style={styles.table}>
            <thead>
              <tr style={styles.tableHeadRow}>
                <th style={styles.thCheckbox}>
                  <input 
                    type="checkbox" 
                    onChange={toggleSelectAll} 
                    checked={selectedIds.length > 0 && selectedIds.length === wishes.length}
                    style={{ cursor: 'pointer' }}
                  />
                </th>
                <th style={styles.thMessage}>Message</th>
                <th style={styles.thAuthor}>Author</th>
                <th style={styles.thStyle}>Lantern</th>
                <th style={styles.thPlace}>Place</th>
                <th style={styles.thDate}>Date</th>
                <th style={styles.thFeature}><span title="Wish of the night">✨</span></th>
              </tr>
            </thead>
            <tbody>
              {wishes.map(wish => (
                <tr key={wish._id} style={wish.featuredAt ? styles.featuredRow : styles.tableRow}>
                  <td style={styles.tdCheckbox}>
                    <input 
                      type="checkbox" 
                      checked={selectedIds.includes(wish._id)}
                      onChange={() => toggleSelect(wish._id)} 
                      style={{ cursor: 'pointer' }}
                    />
                  </td>
                  <td style={styles.tdMessage}>{wish.message}</td>
                  <td style={styles.tdAuthor}>{wish.author}</td>
                  <td style={styles.tdDate}><StyleCell style={wish.style} /></td>
                  <td style={styles.tdDate}>{wish.place || '—'}</td>
                  <td style={styles.tdDate}>
                    {new Date(wish.createdAt).toLocaleDateString()}
                  </td>
                  <td style={styles.tdCheckbox}>
                    <button
                      onClick={() => featureWish(wish)}
                      title={wish.featuredAt ? 'Wish of the night (click to clear)' : 'Make this the wish of the night'}
                      style={wish.featuredAt ? styles.starOn : styles.starOff}
                    >
                      {wish.featuredAt ? '★' : '☆'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {wishes.length === 0 && <p style={styles.emptyText}>No messages found. The database is clean!</p>}
      </div>
    </div>
  );
}

// --- CSS-in-JS STYLES ---
const styles = {
  page: {
    position: 'fixed',    // FIX: Changed from absolute to fixed
    top: 0,
    left: 0,
    right: 0,             // FIX: Locks the right side
    bottom: 0,            // FIX: Locks the bottom so it knows exactly how tall the screen is
    backgroundColor: '#f3f4f6',
    zIndex: 99999, 
    overflowY: 'auto',    // FIX: Forces the scrollbar to appear on THIS specific container
    padding: '20px',
    boxSizing: 'border-box',
    fontFamily: 'system-ui, -apple-system, sans-serif'
  },
  container: {
    maxWidth: '1200px',
    margin: '0 auto',
    backgroundColor: '#ffffff',
    borderRadius: '8px',
    boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
    padding: '20px',
    boxSizing: 'border-box',
  },
  header: {
    marginTop: 0,
    borderBottom: '2px solid #e5e7eb',
    paddingBottom: '15px',
    color: '#111827' 
  },
  controls: {
    display: 'flex',
    gap: '10px',
    margin: '20px 0',
    flexWrap: 'wrap' 
  },
  input: {
    flex: '1',
    minWidth: '200px',
    padding: '10px 15px',
    borderRadius: '6px',
    border: '1px solid #d1d5db',
    fontSize: '16px',
    color: '#000' 
  },
  unlockBtn: {
    backgroundColor: '#111827',
    color: '#ffffff',
    border: 'none',
    padding: '10px 20px',
    borderRadius: '6px',
    cursor: 'pointer',
    fontWeight: 'bold',
    fontSize: '16px',
    whiteSpace: 'nowrap'
  },
  deleteBtn: {
    backgroundColor: '#ef4444',
    color: '#ffffff',
    border: 'none',
    padding: '10px 20px',
    borderRadius: '6px',
    cursor: 'pointer',
    fontWeight: 'bold',
    fontSize: '16px',
    whiteSpace: 'nowrap'
  },
  tableWrapper: {
    overflowX: 'auto', // Horizontal scroll for mobile
    width: '100%',
    border: '1px solid #e5e7eb',
    borderRadius: '6px',
    backgroundColor: '#fff'
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    textAlign: 'left',
    minWidth: '880px' // Forces a minimum width so columns don't crush on phones
  },
  tableHeadRow: {
    backgroundColor: '#f9fafb',
    borderBottom: '2px solid #e5e7eb'
  },
  thCheckbox: { padding: '12px 16px', width: '40px' },
  thMessage: { padding: '12px 16px', color: '#374151', fontWeight: '600' },
  thAuthor: { padding: '12px 16px', color: '#374151', fontWeight: '600', width: '150px' },
  thDate: { padding: '12px 16px', color: '#374151', fontWeight: '600', width: '120px' },
  thStyle: { padding: '12px 16px', color: '#374151', fontWeight: '600', width: '120px' },
  thPlace: { padding: '12px 16px', color: '#374151', fontWeight: '600', width: '110px' },
  thFeature: { padding: '12px 16px', width: '40px' },
  featuredRow: { borderBottom: '1px solid #e5e7eb', backgroundColor: '#fffbeb' },
  featuredNote: { margin: '0 0 16px', padding: '10px 14px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, color: '#92400e' },
  starOn: { border: 'none', background: 'none', cursor: 'pointer', fontSize: 20, color: '#f59e0b', padding: 0 },
  starOff: { border: 'none', background: 'none', cursor: 'pointer', fontSize: 20, color: '#d1d5db', padding: 0 },
  
  tableRow: {
    borderBottom: '1px solid #e5e7eb',
  },
  tdCheckbox: {
    padding: '12px 16px',
    verticalAlign: 'top'
  },
  tdMessage: {
    padding: '12px 16px',
    color: '#111827', 
    maxWidth: '400px', 
    wordWrap: 'break-word',
    lineHeight: '1.5'
  },
  tdAuthor: {
    padding: '12px 16px',
    color: '#4b5563',
    fontWeight: '500',
    wordWrap: 'break-word'
  },
  tdDate: {
    padding: '12px 16px',
    color: '#6b7280',
    fontSize: '0.875rem',
    whiteSpace: 'nowrap'
  },
  emptyText: {
    textAlign: 'center',
    marginTop: '30px',
    color: '#6b7280',
    fontStyle: 'italic'
  }
};