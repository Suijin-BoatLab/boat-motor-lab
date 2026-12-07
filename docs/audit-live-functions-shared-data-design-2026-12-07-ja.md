# 稼働中Edge Functionの共通データ移行方針（2026-12-07）

## 調査の目的と安全範囲

本番Supabaseで実際に稼働している6つのEdge Functionについて、デプロイ済みソースを読み直し、GitHub development版との違いと、共通データ化する際の扱いを整理した。

- 調査対象: `auto-sync-race-results` v27、`backfill-race-history` v3、`sync-race-results` v14、`sync-racer-profiles` v4、`get-race-odds` v18、`sync-official-venue-status` v2
- 本番のデプロイ済みソースと、バックアップブランチに保存したソース6件の内容一致を再確認した。
- GitHub development版と完全一致するかも再確認した。
- DB・アプリ・稼働中Edge Functionへの変更、デプロイ、データ書き込みは行っていない。

## 1. ソースの保存・一致確認

デプロイ済みソースの退避先:
`backup/deployed-edge-functions-20261207`

保存ファイル:
- `docs/deployed-edge-functions-archive/auto-sync-race-results-v27.ts.txt`
- `docs/deployed-edge-functions-archive/backfill-race-history-v3.ts.txt`
- `docs/deployed-edge-functions-archive/sync-race-results-v14.ts.txt`
- `docs/deployed-edge-functions-archive/sync-racer-profiles-v4.ts.txt`
- `docs/deployed-edge-functions-archive/get-race-odds-v18.ts.txt`
- `docs/deployed-edge-functions-archive/sync-official-venue-status-v2.ts.txt`

6件すべて、退避ファイルのソース本文が本番から再取得したソース本文と一致することを確認した。

| 機能 | 本番版 | development版との一致 |
|---|---:|---|
| auto-sync-race-results | v27 | 不一致 |
| backfill-race-history | v3 | 不一致 |
| sync-race-results | v14 | 不一致 |
| sync-racer-profiles | v4 | developmentにファイルなし |
| get-race-odds | v18 | developmentにファイルなし |
| sync-official-venue-status | v2 | developmentにファイルなし |

前回の調査で一致していた `auto-import-motor-history`、`suijin-daily-worker`、`get-motor-history` は今回の6件比較の対象外。今回の結果によって前回結果を変更するものではない。

## 2. 機能ごとの現状と共通化方針

### A. レース結果の自動取得 — auto-sync-race-results v27

本番稼働ソースで確認したこと:
- `race_payout_results` の先頭ユーザー、なければ `race_records` の先頭ユーザーを保存先として選ぶ。
- `race_payout_results` に結果・払戻を保存する。
- `historical_racer_entries` に艇ごとの進入・着順・ST・決まり手等を保存する。
- 既存 `race_entries` にも結果を反映する。
- 保存時の競合キーにも `user_id` が含まれる。
- 本番ソースにはBoatcastからのレース時刻取得、過去結果の補完、人気情報の確認・追記などが含まれ、development版とは異なる。

共通化方針:
- 公式結果・払戻・選手の実績値は共通データ領域へ保存する。
- `race_entries` への書き込みは、公式結果の反映と個人入力・メモを分離してから扱う。既存の個人行をそのまま全体公開しない。
- Boatcast取得や人気情報処理は機能として保持し、保存先だけを共通領域へ段階的に追加する。development版で本番版を上書きしない。

### B. 過去結果の補完 — backfill-race-history v3

本番稼働ソースで確認したこと:
- `historical_motor_entries` の件数が最も多いユーザーを保存先に選ぶ。
- `race_payout_results` と `historical_racer_entries` をそのユーザーの領域に補完する。
- `historical_motor_entries` に結果・進入・STを追記する。
- 競合キーはユーザーIDを含む。

共通化方針:
- 将来の補完先は共通データ領域に一本化する。
- 過去の個人領域の行は削除せず、共通側へ移した後に日付・場・R・艇番などの自然キーで照合する。
- 公式値と利用者が入力・補正した値が混在する項目は、出所を確認できない限り自動統合しない。

### C. 画面/認証経由の結果取得 — sync-race-results v14

本番稼働ソースで確認したこと:
- ログインユーザーを認証する。
- `race_payout_results` に `auth.user.id` を付けて保存する。
- `user_id,race_date,venue_code,race_no` を競合キーに使う。
- 本番版にはBoatcastからのレース時刻取得がある。

共通化方針:
- 公式結果の保存は共通側へ寄せる。
- 認証は残し、個人の予想・閲覧権限が必要な処理は引き続きログインユーザー単位で扱う。
- 既存の個人結果行を一度に書き換えず、共通保存と既存互換を並行確認する。

### D. 選手プロフィール取得 — sync-racer-profiles v4

本番稼働ソースで確認したこと:
- ログインユーザーを認証する。
- `racer_master` を `user_id=auth.user.id` で読み、同じユーザーの行だけ更新する。
- 選手登録番号を使って外部プロフィールを取得し、名前・級別・支部・期・出身地・生年月日等を更新する。
- サーバー側の管理キーを使うが、処理対象は認証ユーザーの行に限定している。

共通化方針:
- 公式プロフィールは選手登録番号を共通キーにして一度だけ保存する。
- お気に入り、個人メモ、利用者独自の評価が同じ表にある場合は別管理にする。
- 既存の `racer_master` を即時に公開化・改造しない。

### E. オッズ取得 — get-race-odds v18

本番稼働ソースで確認したこと:
- BOAT RACE公式ページから複数券種のオッズを取得する。
- `race_odds_cache` を日付・場・R・券種で読み書きする。
- キャッシュのキーに `user_id` はなく、管理権限で共通キャッシュに保存する。
- 取得時刻・公式更新時刻・組番対応の検査を行い、一定時間キャッシュを返す。

共通化方針:
- 現行の `race_odds_cache` は共通データとして維持する方向。
- 締切時点の確定スナップショットとは別物として扱う。現行キャッシュを締切時オッズと誤認しない。
- 締切スナップショットは全レースをサーバー側で取得する別処理・別状態として設計する。既存の個人予想に紐づく保存履歴は個人データとして維持する。

### F. 開催状況取得 — sync-official-venue-status v2

本番稼働ソースで確認したこと:
- 公式BOAT RACE開催一覧を取得する。
- 24場の開催状況を `official_venue_status` に保存する。
- 主キー相当の単位は日付・場で、`user_id` を使わない。
- 公式ページからの検出件数が少ない場合は保存を中止する安全策がある。
- 公式ページに掲載がない場は「開催なし」として記録する実装がある。

共通化方針:
- 既に共通保存の形なので、現行の保存構造を基本的に維持する。
- ただし「公式一覧に掲載なし」を「開催なし」と判断する扱いは、公式ページの読み取り状態・開催日程と照合し、誤判定を避ける品質確認を行う。
- ユーザー別に複製保存しない。

## 3. 今後の共通データ保存先の整理

| データ | 現在の主な保存先 | 将来の扱い |
|---|---|---|
| 選手プロフィール | racer_master（user_idあり） | 共通選手マスター |
| 選手の過去出走・ST・着順 | historical_racer_entries（user_idあり） | 共通選手履歴 |
| モーター・展示・直線・回り足 | historical_motor_entries（user_idあり） | 公式取得値と個人入力値を分離して共通化 |
| 結果・払戻 | race_payout_results（user_idあり） | 共通結果・払戻 |
| オッズの最新キャッシュ | race_odds_cache（user_idなし） | 共通キャッシュを維持 |
| 締切時オッズ | race_odds_snapshots（現状は個人保存経路） | 共通締切取得と個人予想履歴を分離 |
| 開催状況 | official_venue_status（user_idなし） | 共通データを維持 |

## 4. 実装順序（提案）

1. 共通保存先の項目・キー・閲覧権限を確定する。既存テーブルは触らない。
2. 公式取得処理に共通保存を追加できるよう、別名の新しい処理または別経路を用意する。現行処理を直接置換しない。
3. 既存の個人保存と共通保存を並行させ、件数・キー・主要項目を照合する。
4. 共通データを読むだけのテスト画面/APIで、既存ユーザーと新規ユーザーが同じ結果を見られることを確認する。
5. その後に限り、画面単位で共通データ参照へ切り替える。
6. 旧データの削除や既存関数の置換は、移行完了・復旧手順・別途承認の後に行う。

## 5. 現段階で実施しないこと

- 本番/開発DBのテーブル変更・データ移動
- RLSや公開権限の変更
- 本番または開発SupabaseへのEdge Function再デプロイ
- GitHub developmentの現行関数ソースの上書き
- アプリ接続先の変更
- 既存の個人データや予想ロジックの削除・初期化

## 結論

共通化の中心は「公式データを誰か1人のユーザー領域に保存する仕組み」をやめ、公式データ専用の共通保存先に一度だけ保存すること。

ただし、6機能すべてを同じ方法で変更するわけではない。結果取得・過去補完・選手プロフィールは保存先の設計変更が必要。オッズキャッシュと開催状況は既に共通保存の形があるため、基本的には維持し、締切時オッズの確実な共通取得を別途設計する。

本書は調査・設計記録であり、実装・移行完了を意味しない。
