-- =========================================================
-- 桜区 ポスター掲示場マップ：データベースの設定
-- Supabase の SQL Editor で、このファイルを丸ごと1回実行します。
-- 合言葉はこのファイルに書きません（最後に別の手順で設定します）。
-- =========================================================

create extension if not exists pgcrypto with schema extensions;

-- 1. テーブル -------------------------------------------------

-- 掲示場（1か所1行）
create table if not exists public.boards (
  id          text primary key,              -- 「投票区-設置番号」例: 16-1
  precinct    integer not null,              -- 投票区
  number      integer not null,              -- 設置番号
  place       text not null,                 -- 場所（設置場所の目標）
  address     text not null,                 -- 住所
  lat         double precision not null,     -- 緯度
  lng         double precision not null,     -- 経度
  status      smallint not null default 0
              check (status between 0 and 3),-- 0:未 1:貼った 2:異常 3:要確認
  updated_by  text,                          -- 最後に変えた人の名前
  updated_at  timestamptz                    -- 最後に変えた日時
);

-- 変更履歴（状態を変えるたびに1行増える）
create table if not exists public.status_log (
  id          bigserial primary key,
  board_id    text not null references public.boards(id) on delete cascade,
  old_status  smallint,
  new_status  smallint not null,
  updated_by  text not null,
  created_at  timestamptz not null default now()
);
create index if not exists status_log_board_idx on public.status_log(board_id, created_at desc);

-- 設定（合言葉はここだけに置く。暗号化した形で保存）
create table if not exists public.settings (
  key   text primary key,
  value text not null
);

-- 2. RLS（行ごとの読み書きの制限）を有効にする ----------------
alter table public.boards     enable row level security;
alter table public.status_log enable row level security;
alter table public.settings   enable row level security;

-- 3. 閲覧：誰でも boards と status_log を読める ---------------
drop policy if exists boards_read on public.boards;
create policy boards_read on public.boards
  for select to anon, authenticated using (true);

drop policy if exists status_log_read on public.status_log;
create policy status_log_read on public.status_log
  for select to anon, authenticated using (true);

-- ポリシーだけでは読めない。権限（GRANT）も必ず付ける
grant usage on schema public to anon, authenticated;
grant select on public.boards, public.status_log to anon, authenticated;

-- 直接の書き込みは禁止。settings は読むことも禁止
revoke insert, update, delete, truncate on public.boards, public.status_log from anon, authenticated;
revoke all on public.settings from anon, authenticated;
revoke all on sequence public.status_log_id_seq from anon, authenticated;

-- 4. 書き込み：合言葉つきの関数だけで状態を変える --------------
create or replace function public.set_board_status(
  p_id         text,
  p_status     integer,
  p_passphrase text,
  p_name       text
) returns public.boards
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_hash  text;
  v_name  text := btrim(coalesce(p_name, ''));
  v_old   smallint;
  v_row   public.boards;
begin
  select value into v_hash from public.settings where key = 'passphrase';
  if v_hash is null or p_passphrase is null
     or extensions.crypt(p_passphrase, v_hash) <> v_hash then
    perform pg_sleep(1);  -- 当てずっぽうの連打を遅らせる
    raise exception '合言葉が違います' using errcode = '28000';
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 30 then
    raise exception '名前を1〜30文字で入れてください' using errcode = '22023';
  end if;
  if p_status is null or p_status < 0 or p_status > 3 then
    raise exception '状態の値が正しくありません' using errcode = '22023';
  end if;

  select status into v_old from public.boards where id = p_id for update;
  if not found then
    raise exception '掲示場が見つかりません: %', p_id using errcode = 'P0002';
  end if;

  update public.boards
     set status = p_status, updated_by = v_name, updated_at = now()
   where id = p_id
  returning * into v_row;

  insert into public.status_log(board_id, old_status, new_status, updated_by)
  values (p_id, v_old, p_status, v_name);

  return v_row;
end;
$$;

revoke all on function public.set_board_status(text, integer, text, text) from public;
grant execute on function public.set_board_status(text, integer, text, text) to anon, authenticated;

-- 5. Realtime：boards の変更を各端末へすぐ届ける ---------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'boards'
  ) then
    alter publication supabase_realtime add table public.boards;
  end if;
end $$;

-- 6. 合言葉のひな形 --------------------------------------------
-- ここでは「誰も知らないランダムな値」を入れておくだけ。
-- 実際の合言葉は README の「合言葉の設定・変更」の update 文1本で入れる。
insert into public.settings(key, value)
values ('passphrase', extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')))
on conflict (key) do nothing;
