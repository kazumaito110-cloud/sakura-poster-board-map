'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { supabase, supabaseConfigured, STATUSES, statusOf, type Board } from '@/lib/supabase';

type Live = 'connecting' | 'live' | 'offline';

const CENTER: [number, number] = [35.862, 139.612]; // 桜区のおおよその中心
const NAME_KEY = 'pbm.name';
const PASS_KEY = 'pbm.pass';

function load(key: string): string {
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
}
function save(key: string, value: string) {
  try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key); } catch { /* 保存できない環境では無視 */ }
}

function fmt(ts: string | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  return d.toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...kids: (Node | string | null)[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.setAttribute('style', v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null) e.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null) e.append(c);
  return e;
}

export default function BoardMap() {
  const mapDiv = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markers = useRef(new Map<string, L.CircleMarker>());
  const boardsRef = useRef(new Map<string, Board>());
  const [boards, setBoards] = useState<Board[]>([]);
  const [live, setLive] = useState<Live>('connecting');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [showSettings, setShowSettings] = useState(false);
  const [name, setName] = useState('');
  const [pass, setPass] = useState('');
  const pending = useRef<null | { id: string; status: number }>(null);
  const reqRef = useRef<(id: string, status: number) => void>(() => {});
  const credRef = useRef({ name: '', pass: '' });
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;

  useEffect(() => {
    const n = load(NAME_KEY), p = load(PASS_KEY);
    setName(n); setPass(p); credRef.current = { name: n, pass: p };
  }, []);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? '' : t)), 3000);
  }, []);

  // ---- ポップアップの中身 ----
  const popupContent = useCallback((b: Board): HTMLElement => {
    const s = statusOf(b.status);
    const buttons = el('div', { class: 'sbtns' },
      ...STATUSES.map((st) => el('button', {
        type: 'button',
        class: 'sbtn' + (st.value === b.status ? ' on' : ''),
        style: `--c:${st.accent}`,
        onclick: () => reqRef.current(b.id, st.value),
      }, st.label)));
    return el('div', { class: 'pop' },
      el('div', { class: 'pid' }, `${b.id}`, el('span', { class: 'pst', style: `background:${s.accent}` }, s.label)),
      el('div', { class: 'pplace' }, b.place),
      el('div', { class: 'paddr' }, b.address),
      buttons,
      el('div', { class: 'pmeta' }, b.updated_by ? `更新：${b.updated_by}（${fmt(b.updated_at)}）` : 'まだ更新されていません'),
      el('a', { href: `https://www.google.com/maps/search/?api=1&query=${b.lat},${b.lng}`, target: '_blank', rel: 'noopener noreferrer', class: 'plink' }, 'Googleマップで開く'),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- マーカーを最新の状態にする ----
  const draw = useCallback((b: Board) => {
    const map = mapRef.current;
    if (!map) return;
    const color = statusOf(b.status).color;
    let m = markers.current.get(b.id);
    if (!m) {
      m = L.circleMarker([b.lat, b.lng], { radius: 10, color: '#222', weight: 1.5, fillColor: color, fillOpacity: 0.9 });
      m.bindTooltip(b.id, { permanent: false, direction: 'top' });
      m.bindPopup(() => popupContent(boardsRef.current.get(b.id)!), { maxWidth: 280, minWidth: 240 });
      markers.current.set(b.id, m);
    }
    m.setStyle({ fillColor: color });
    if (hiddenRef.current.has(b.status)) m.remove();
    else if (!map.hasLayer(m)) m.addTo(map);
    if (m.isPopupOpen()) m.setPopupContent(popupContent(b));
  }, [popupContent]);

  const applyBoard = useCallback((b: Board) => {
    boardsRef.current.set(b.id, b);
    draw(b);
    setBoards(Array.from(boardsRef.current.values()));
  }, [draw]);

  const fetchAll = useCallback(async () => {
    const { data, error } = await supabase.from('boards').select('*').order('precinct').order('number');
    if (error) { setError('データを読み込めませんでした：' + error.message); return; }
    setError('');
    for (const b of data as Board[]) { boardsRef.current.set(b.id, b); draw(b); }
    setBoards(Array.from(boardsRef.current.values()));
  }, [draw]);

  // ---- 状態の変更（合言葉つきの関数を呼ぶ） ----
  const doChange = useCallback(async (id: string, status: number) => {
    const { name, pass } = credRef.current;
    const before = boardsRef.current.get(id);
    if (!before) return;
    applyBoard({ ...before, status, updated_by: name, updated_at: new Date().toISOString() });
    const { data, error } = await supabase.rpc('set_board_status', { p_id: id, p_status: status, p_passphrase: pass, p_name: name });
    if (error) {
      applyBoard(before);
      if (error.message.includes('合言葉')) {
        pending.current = { id, status };
        setShowSettings(true);
        flash('合言葉が違います。入れ直してください。');
      } else {
        flash('変更できませんでした：' + error.message);
      }
      return;
    }
    if (data) applyBoard(data as Board);
    flash(`${id} を「${statusOf(status).label}」にしました`);
  }, [applyBoard, flash]);

  const requestChange = useCallback((id: string, status: number) => {
    const { name, pass } = credRef.current;
    if (!name || !pass) { pending.current = { id, status }; setShowSettings(true); return; }
    void doChange(id, status);
  }, [doChange]);
  // ポップアップ内のボタンから最新の関数を呼べるようにする
  reqRef.current = requestChange;

  // ---- 地図とリアルタイム接続の準備 ----
  useEffect(() => {
    if (!mapDiv.current || mapRef.current) return;
    const map = L.map(mapDiv.current, { zoomControl: false, preferCanvas: true }).setView(CENTER, 14);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">国土地理院</a>',
    }).addTo(map);
    mapRef.current = map;

    if (!supabaseConfigured) { setError('Supabase の設定がありません（ビルド時の環境変数）'); setLive('offline'); return; }

    void fetchAll();
    const ch = supabase
      .channel('boards-live')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'boards' }, (payload) => {
        applyBoard(payload.new as Board);
      })
      .subscribe((st) => {
        if (st === 'SUBSCRIBED') { setLive('live'); void fetchAll(); }
        else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') setLive('offline');
      });

    const onVisible = () => { if (document.visibilityState === 'visible') void fetchAll(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
      void supabase.removeChannel(ch);
      map.remove(); mapRef.current = null; markers.current.clear();
    };
  }, [fetchAll, applyBoard]);

  // 絞り込みが変わったらマーカーを出し入れ
  useEffect(() => { boardsRef.current.forEach((b) => draw(b)); }, [hidden, draw]);

  const counts = useMemo(() => {
    const c: Record<number, number> = {};
    for (const b of boards) c[b.status] = (c[b.status] ?? 0) + 1;
    return c;
  }, [boards]);
  const done = counts[1] ?? 0;
  const total = boards.length;

  const locate = () => {
    const map = mapRef.current;
    if (!map || !navigator.geolocation) { flash('現在地を使えません'); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const ll: [number, number] = [p.coords.latitude, p.coords.longitude];
        L.circleMarker(ll, { radius: 7, color: '#fff', weight: 3, fillColor: '#1565C0', fillOpacity: 1 }).addTo(map);
        map.setView(ll, 17);
      },
      () => flash('現在地を取得できませんでした'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const saveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim(), p = pass;
    if (!n) { flash('名前を入れてください'); return; }
    if (!p) { flash('合言葉を入れてください'); return; }
    save(NAME_KEY, n); save(PASS_KEY, p);
    credRef.current = { name: n, pass: p };
    setShowSettings(false);
    const pnd = pending.current; pending.current = null;
    if (pnd) void doChange(pnd.id, pnd.status);
  };

  const forget = () => {
    save(PASS_KEY, ''); setPass(''); credRef.current = { ...credRef.current, pass: '' };
    flash('この端末から合言葉を消しました');
  };

  const liveLabel = live === 'live' ? '即時共有中' : live === 'connecting' ? '接続中…' : '切断（再接続を試みています）';

  return (
    <div className="app">
      <header className="bar">
        <div className="title">桜区 ポスター掲示場マップ</div>
        <div className={`live ${live}`}><span className="dot" />{liveLabel}</div>
        <button type="button" className="gear" onClick={() => setShowSettings(true)} aria-label="名前と合言葉">
          {credRef.current.name ? credRef.current.name : '名前・合言葉'}
        </button>
      </header>

      <div className="chips">
        <span className="prog">貼った {done}/{total}</span>
        {STATUSES.map((s) => (
          <button key={s.value} type="button"
            className={'chip' + (hidden.has(s.value) ? ' off' : '')}
            style={{ ['--c' as any]: s.color }}
            onClick={() => setHidden((h) => { const n = new Set(h); n.has(s.value) ? n.delete(s.value) : n.add(s.value); return n; })}>
            <span className="sw" />{s.label} {counts[s.value] ?? 0}
          </button>
        ))}
      </div>

      <div ref={mapDiv} className="map" />

      <button type="button" className="locate" onClick={locate}>現在地</button>
      {error && <div className="err">{error}</div>}
      {toast && <div className="toast">{toast}</div>}

      {showSettings && (
        <div className="modal" onClick={() => { setShowSettings(false); pending.current = null; }}>
          <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={saveSettings}>
            <h2>名前と合言葉</h2>
            <p className="hint">見るだけなら入力は不要です。状態を変えるときに使います。名前は更新者として記録されます。</p>
            <label>名前（ニックネーム可）
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} autoComplete="nickname" placeholder="例：さくら太郎" />
            </label>
            <label>合言葉
              <input value={pass} onChange={(e) => setPass(e.target.value)} type="password" autoComplete="off" />
            </label>
            <div className="row">
              <button type="submit" className="primary">保存</button>
              <button type="button" onClick={() => { setShowSettings(false); pending.current = null; }}>閉じる</button>
            </div>
            <button type="button" className="link" onClick={forget}>この端末から合言葉を消す</button>
          </form>
        </div>
      )}
    </div>
  );
}
