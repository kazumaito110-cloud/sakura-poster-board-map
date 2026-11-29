import { createClient } from '@supabase/supabase-js';

// 公開してよいキー（publishable / anon）だけをビルド時の環境変数で渡す。
// service_role キーはこのアプリでは一切使わない。
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const supabaseConfigured = Boolean(url && key);

export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: { params: { eventsPerSecond: 10 } },
});

export type Board = {
  id: string;
  precinct: number;
  number: number;
  place: string;
  address: string;
  lat: number;
  lng: number;
  status: number;
  updated_by: string | null;
  updated_at: string | null;
};

export const STATUSES = [
  // color：ピンの塗り色　accent：ボタンの枠・文字やラベルの色
  { value: 0, label: '未', color: '#FFFFFF', accent: '#616161' },
  { value: 1, label: '貼った', color: '#2E7D32', accent: '#2E7D32' },
  { value: 2, label: '異常', color: '#E65100', accent: '#E65100' },
  { value: 3, label: '要確認', color: '#8E24AA', accent: '#8E24AA' },
] as const;

export function statusOf(v: number) {
  return STATUSES.find((s) => s.value === v) ?? { value: v, label: '不明', color: '#666666', accent: '#666666' };
}
