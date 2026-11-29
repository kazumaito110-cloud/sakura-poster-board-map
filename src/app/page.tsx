'use client';

import dynamic from 'next/dynamic';

const BoardMap = dynamic(() => import('@/components/BoardMap'), {
  ssr: false,
  loading: () => <div className="loading">地図を読み込み中…</div>,
});

export default function Page() {
  return <BoardMap />;
}
