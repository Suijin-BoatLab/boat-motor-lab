# BOAT MOTOR LAB 会員制・データ公開設計（実装前方針）

## 目的
販売開始時に、未ログイン利用者や無料会員が有料機能・履歴データへ無制限にアクセスできないようにする。同時に、現在の履歴データと個人のレース記録を失わず、既存利用者の利用を壊さない。

## 現状確認（2026-11-29）
- Supabase project: `lampwxgrkrxjszmeodls`（ACTIVE_HEALTHY）
- フロントエンドは `index.html` から Supabase JS を直接利用している。
- メールのマジックリンク認証（`signInWithOtp`）とセッション永続化を実装済み。
- 履歴取得・保存の多くは `cloudUser.id` を条件にしたユーザー単位のクエリ。
- `historical_racer_entries` は実数約306,274行、`historical_motor_entries` は約296,738行、`race_payout_results` は約51,031行。これらは各1つの user_id に所有され、ownerless row は確認されなかった。
- `historical_weather_entries` は約51,653行で、user_id を持たない。
- 対象テーブルはRLS有効。選手・モーター・払戻の履歴は現状、主に authenticated + 自分の user_id に限定されている。
- 一部の会場情報には anon を含む読み取りポリシーがある。公開用マスタと会員向け履歴を同じ扱いにしないこと。

## データ区分
1. **共有分析データ**：選手履歴、モーター履歴、払戻、気象など。会員が共通利用する読み取り専用データとして将来整理する。
2. **個人データ**：ユーザーが入力したレース記録、メモ、端末同期、個人設定。本人だけが読み書きできる。
3. **運営データ**：収集ジョブ、検証ログ、管理用スナップショット。一般会員から直接アクセスさせない。
4. **公開情報**：ログイン前の紹介ページ、サンプル画面、利用案内など。実データや有料分析結果は出さない。

## 会員権限
- 未ログイン：紹介・サンプルのみ。
- 無料会員：無料枠として明示した機能とデータだけ。
- 有料会員：契約中プランに含まれる分析・履歴機能。
- 管理者：収集・検証・会員管理。一般会員とは別の権限。
- 課金状態はフロントの表示切替だけで判定しない。サーバー側で本人確認と有効な契約状態を検証する。

## セキュリティ原則
- フロントエンドに置く publishable key は公開前提。これ自体を認証・課金判定に使わない。
- secret/service_role key はブラウザへ絶対に置かない。
- 共有データは一般会員から INSERT / UPDATE / DELETE できない設計にする。
- 有料データの取得はサーバー側の認証・権限チェックを経由させる。Edge Function等を使う場合は利用者JWTを検証し、契約状態・対象プラン・取得範囲をサーバー側で判定する。
- 個人データは引き続き user_id によるRLSを維持する。
- APIのURLや画面を隠すだけの制限はアクセス制御とみなさない。
- 共有データと個人データの権限を同一テーブル・同一ポリシーで混在させない。

## 既存データの移行方針（まだ実行しない）
- 現在の履歴テーブルは1ユーザー所有の形で格納されている。新規会員は現行RLSのままでは既存履歴を読めない。
- 既存行の user_id を一括変更したり、anon向けSELECTを追加したりしない。
- 先にバックアップ、件数・主キー・重複・日付範囲の照合、復元手順を用意する。
- その後、共有データ専用領域への移行方法を検証環境でテストする。元テーブルは検証・照合が終わるまで保持する。
- 共有領域への移行後も、会員に直接編集・削除権限を付与しない。
- データ提供元の利用規約・再配布条件を確認し、販売可能な範囲を確定してから公開する。

## 実装順序とリリースゲート
1. 現行テーブル、RLS、RPC、Edge Function、フロントの全アクセス箇所を棚卸しする。
2. 無料・有料プランと利用可能機能を確定する。
3. 会員権限をサーバー側で判定する仕組みを、既存データに触れず追加する。
4. 共有データと個人データの分離を検証環境で設計・テストする。
5. バックアップと復元テストを完了してから、既存履歴の移行を別工程で実施する。
6. 未ログイン・無料・有料・期限切れ・別ユーザー・管理者の各アカウントで、読み取り／書き込み／URL直アクセスをテストする。
7. 実機で確認し、ユーザーの明示承認後にのみ本番反映する。

## この文書作成時点で実施していないこと
- Supabaseのテーブル、データ、RLSポリシー、RPC、Edge Functionの変更
- 既存データのコピー、移動、削除
- PRのマージ、本番デプロイ、課金サービス接続


## 実装棚卸しの追加結果（2026-11-29、読み取り専用）

### フロントエンド
- `index.html` は Supabase JS をブラウザから直接利用し、メールのマジックリンク認証を行う。
- ブラウザから直接参照しているテーブル：`historical_motor_daily`、`historical_motor_entries`、`historical_racer_entries`、`original_exhibition_collection_checks`、`race_entries`、`race_payout_results`、`race_prediction_backtest_runs`、`race_records`、`racer_f_incidents`、`racer_f_incidents_enriched`、`racer_f_period_summary`、`racer_incident_source_snapshots`、`racer_master`、`racer_shobugake_source_snapshots`、`venue_equipment_generations`、`venue_original_exhibition_capabilities`。
- 多くの個人・履歴クエリは `cloudUser.id` による絞り込みを行う。会員共有化の際は、全クエリを一律に user_id 条件から外すのではなく、共有データ専用APIへ切り替える必要がある。
- フロントから呼び出すEdge Function：`analyze-race-motors`、`backfill-race-grade-history`、`backfill-racer-f-history`、`collect-original-exhibition`、`get-motor-history`、`import-motor-history-range`、`import-racer-history-csv`、`import-racer-history-db`、`run-prediction-backtest`、`sync-kyoteibiyori-shobugake-data`、`sync-race-results`、`sync-racer-profiles`。

### Edge Function
- 現在のプロジェクトには複数のACTIVEなEdge Functionがある。
- 利用者向け分析・履歴取得の主要関数（例：`analyze-race-motors`、`get-motor-history`、`import-motor-history-range`、`run-prediction-backtest`、`sync-race-results`、`collect-original-exhibition`）は、関数設定でJWT検証が有効で、コード内でも利用者トークンを検証する実装を確認した。
- 一方、JWT検証が無効の関数も存在する。調査した自動収集・バックフィル系の一部は `x-cron-token` と Vault 内の秘密値を照合していた。JWT検証無効だけで直ちに未認証アクセス可能と断定せず、各関数の内部認証と呼び出し元を個別に確認する。
- 管理・収集関数と会員向け関数は、将来の運用上も明確に分離し、会員向けAPIから管理操作を呼べないようにする。

### 重要な追加確認：SECURITY DEFINER RPC
- `public.get_racer_course_decision_method_stats_6m_pre_race(date, text[])` は `SECURITY DEFINER` で定義され、`search_path=public` が設定されている。
- この関数は `historical_racer_entries` を読み、指定された登録番号配列について、対象日より前6か月の実進入コース別集計（出走数・決まり手数・率）を返す。
- 関数の EXECUTE 権限は `PUBLIC`、`anon`、`authenticated`、`service_role` に付与されていることを確認した。
- 関数定義には `auth.uid()` や契約プランの検証が見当たらず、履歴テーブルのRLSとは別経路で集計結果を取得できる可能性がある。これを直ちに脆弱性と断定はしないが、販売開始前の優先確認事項とする。
- 次の安全な対応：このRPCの呼び出し箇所・実際の返却可能範囲を確認し、代替実装を準備したうえで、検証環境で anon 実行拒否・authenticated 実行許可をテストする。本番の EXECUTE 権限はまだ変更しない。

### 次の実装前チェック
1. 全ての SECURITY DEFINER 関数について、呼び出し権限・認証確認・返却データを一覧化する。
2. JWT検証無効のEdge Functionについて、内部トークン検証と呼び出し元を照合する。
3. 共有履歴の読み取りはサーバー側の会員権限チェックを経由させる設計にし、現行のユーザー所有データへの直接クエリを維持する。
4. 課金サービス接続前に、会員プラン情報の信頼できる保存場所と更新元（Webhook等）を決める。
5. 上記確認が終わるまで、本番RLS・RPC権限・Edge Function設定・データ行は変更しない。
