# 桜区 ポスター掲示場マップ

さいたま市桜区のポスター掲示場（133か所）の状態を、地図で共有するウェブアプリです。

- 地図のピンを押すと、状態を「未／貼った／異常／要確認」に切り替えられます。
- 誰かが変えると、ほかの人のスマホ・PCにすぐ反映されます（再読み込み不要）。画面上部に「即時共有中」と出ていれば接続できています。
- 見るだけなら誰でも使えます。状態を変えるには「合言葉」が必要です。
- 変えた人の名前と日時が残ります（変更履歴は `status_log` テーブル）。

元：[team-mirai-volunteer/poster-map](https://github.com/team-mirai-volunteer/poster-map) を改造（GPL-3.0）。

## ライセンス

GPL-3.0（`LICENSE` を参照）。元のプロジェクトのライセンスを引き継いでいます。
このプログラムを他の人に配る場合は、ソースコードも一緒に渡してください。

## データの出どころ

- `data/boards.csv`：埼玉県が公表した「ポスター掲示場の場所」一覧（さいたま市桜区、2026年2月8日執行の衆議院議員総選挙、掲示場数133・投票区18）をもとに作成。
- 緯度経度：元のプロジェクトのデータ（国土地理院の住所検索で付けたもの）を使用。7-4・7-6・7-7 は大字の代表点のため、現地で位置を確かめてください。
- 次の選挙で掲示場が変わったら、`data/boards.csv` と `supabase/seed.sql` を作り直して、SQL Editor で seed.sql を実行します（状態と更新者は消えません）。

## しくみ

| 部分 | 使っているもの |
|---|---|
| 画面 | Next.js（静的出力）、Leaflet、国土地理院の淡色地図 |
| 共有データ | Supabase（Postgres + Realtime） |
| 公開 | Netlify（zip をドラッグして公開） |

- 閲覧：`anon` は `boards` と `status_log` を読めるだけ（RLS ＋ GRANT）。
- 書き込み：テーブルへの直接の書き込みは禁止。`set_board_status(番号, 状態, 合言葉, 名前)` という関数だけで変更し、合言葉が違えばエラーになります。
- 合言葉は `settings` テーブルにだけ、暗号化（bcrypt）して保存しています。ソースコードと SQL ファイルには書いていません。
- 画面に入れる鍵は公開してよい publishable（anon）キーだけです。service_role キーは使いません。

## 合言葉の設定・変更

Supabase の画面で、左の「SQL Editor」を開き、次の1行の「ここを変更」を新しい合言葉に書き換えて「Run」を押します。

```sql
update public.settings set value = extensions.crypt('ここを変更', extensions.gen_salt('bf')) where key = 'passphrase';
```

- 「Success. No rows returned」と出れば完了です。すぐに新しい合言葉に切り替わります。
- 実行したあとの SQL Editor のタブは閉じてください（画面に合言葉が残らないように）。
- 前の合言葉を覚えている端末は、次に状態を変えたときに「合言葉が違います」と出るので、入れ直してもらいます。

## 最初の設定（1回だけ）

1. Supabase で新しいプロジェクトを作る（リージョンは Tokyo）。
2. SQL Editor で `supabase/schema.sql` を実行する。
3. SQL Editor で `supabase/seed.sql` を実行する。最後に「133」と出ればOK。
4. 上の「合言葉の設定・変更」で合言葉を入れる。

## ビルドと公開

```bash
npm install
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co \
NEXT_PUBLIC_SUPABASE_ANON_KEY=（publishable / anon キー） \
npm run build
cd dist && zip -r ../site.zip . && cd ..
```

- `site.zip` を開くと、直下に `index.html` がある形にします（フォルダごと入れない）。
- Netlify のプロジェクト画面の「Deploys」に、`site.zip` を1つだけドラッグします。複数のファイルを選んで落とすと失敗します。`app.netlify.com/drop` は別のサイトが増えるので使いません。
- Netlify の「Site configuration」→「Visitor access」が Private だと 401 になります。公開にしておきます。

## GitHub を非公開にしたいとき

フォークのままでは非公開にできません。リポジトリの「Settings」→「Leave fork network」で切り離してから、「Change visibility」で Private にします。
