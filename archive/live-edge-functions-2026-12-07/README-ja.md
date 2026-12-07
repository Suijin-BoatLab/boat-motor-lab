# 稼働中 Edge Function ソース保全記録（2026-12-07）

## 目的
本番 Supabase で稼働している Edge Function のソースを、将来の比較・復元に備えて保全した記録。

## 保存先と取得元
- リポジトリ：`Suijin-BoatLab/boat-motor-lab`
- 保全専用ブランチ：`archive/live-edge-functions-20261207`
- 取得元：本番 Supabase プロジェクト `lampwxgrkrxjszmeodls`
- 保存先は専用ブランチのみ。開発用ブランチ `development` には変更していない。
- 取得は読み取りのみ。関数の実行・再デプロイ・停止・設定変更は行っていない。

## 保存した関数一覧（全35本）

| 処理名 | 稼働バージョン | Supabase SHA256 | 保存先 |
|---|---:|---|---|
| backfill-original-exhibition | 3 | `826b016f6803fd2b20faa453657bb7100a0fda71c2b62de316340a16b10e4a02` | `archive/live-edge-functions-2026-12-07/backfill-original-exhibition/index.ts` |
| collect-original-exhibition | 6 | `357a139805dc2273f10d7ed486a53a61c273f291b0a5f96a01597eb0851bf71e` | `archive/live-edge-functions-2026-12-07/collect-original-exhibition/index.ts` |
| sync-kyoteibiyori-shobugake-data | 3 | `9397714328744420e2d40e704c07e762166c50b17a0de81631284b36073955ef` | `archive/live-edge-functions-2026-12-07/sync-kyoteibiyori-shobugake-data/index.ts` |
| suijin-daily-enqueue | 2 | `84eace3fe1ea409f798bbcc9da11064c0b1be076f54e22563aae39156f5b9b43` | `archive/live-edge-functions-2026-12-07/suijin-daily-enqueue/index.ts` |
| sync-kyoteibiyori-shinsa-data | 1 | `c175d3cfd5ac98593fb6fa211847a27acb439d38cac851c7d8c6073404b87d18` | `archive/live-edge-functions-2026-12-07/sync-kyoteibiyori-shinsa-data/index.ts` |
| collect-official-series-score | 8 | `3886523da58b0d3622690d149436177582f4d6d82ad4c033aed62a3301738305` | `archive/live-edge-functions-2026-12-07/collect-official-series-score/index.ts` |
| auto-sync-weather-current | 1 | `10fc2fd9722dd60b7979e36b505b8e112c60e9648b343a91141ed961cfc5fcb5` | `archive/live-edge-functions-2026-12-07/auto-sync-weather-current/index.ts` |
| get-motor-history | 2 | `968f6694d185e8df53e7ede003d5476f38e48d5366fa51da46254aedeeabdae9` | `archive/live-edge-functions-2026-12-07/get-motor-history/index.ts` |
| sync-race-results | 14 | `730b6207e57a6e32ea127de096a36cd38288251162cb74f7041335a12bc080c0` | `archive/live-edge-functions-2026-12-07/sync-race-results/index.ts` |
| import-racer-history-db | 4 | `018ecf2e23a0939b3a94f1dd43b3d6c9867d3a41ada6203b153e70af03dcaf1a` | `archive/live-edge-functions-2026-12-07/import-racer-history-db/index.ts` |
| import-racer-history-public | 1 | `89183fc088110b18b2ab17956cbf228f63fc9b684d8b374261ecfa74a23c3915` | `archive/live-edge-functions-2026-12-07/import-racer-history-public/index.ts` |
| probe-motor-maintenance-source | 2 | `475daccca6c4d8678df51b12a679b330ac9e3ff671acd67a638ec8187af1de04` | `archive/live-edge-functions-2026-12-07/probe-motor-maintenance-source/index.ts` |
| import-motor-history-day | 4 | `b6cc48d64d45d67833d739258b44dc2e1a3b24b20dc969ce905d2e7c690c40bc` | `archive/live-edge-functions-2026-12-07/import-motor-history-day/index.ts` |
| probe-official-series-score | 3 | `06584af7ebb4ccc03a5ab7356a832fcf43508b26a625942f3faef14701a49414` | `archive/live-edge-functions-2026-12-07/probe-official-series-score/index.ts` |
| analyze-race-motors | 102 | `36638ab9038ea60b93ad3f24587f025e444d2bbb885925e5259b4db08668535e` | `archive/live-edge-functions-2026-12-07/analyze-race-motors/index.ts` |
| enqueue-auto-predictions | 3 | `04d912d67835a0e59ce30ec85f098b1c32b2ed66a483cfd58c87e5a21064120f` | `archive/live-edge-functions-2026-12-07/enqueue-auto-predictions/index.ts` |
| backfill-race-history | 3 | `67c94cc6debd925e4d12629259df7a509f2bbdd094e5d578ecc6d258426f107f` | `archive/live-edge-functions-2026-12-07/backfill-race-history/index.ts` |
| suijin-daily-worker | 13 | `1796f17942cf4dbb21e979208f573afd80e1cc7eec15bd5a67da9bd335c03908` | `archive/live-edge-functions-2026-12-07/suijin-daily-worker/index.ts` |
| sync-racer-profiles | 4 | `1187018f042a4d07829a2ef87e03659ffc590dc05119cc5fdfbf0f2a5ac3e8fc` | `archive/live-edge-functions-2026-12-07/sync-racer-profiles/index.ts` |
| auto-sync-race-results | 27 | `6a0ab27119e26dc1a0b8396709aae872ff3965c52b12d30a95175b57938b5da7` | `archive/live-edge-functions-2026-12-07/auto-sync-race-results/index.ts` |
| sync-kyoteibiyori-race-f-data | 3 | `d7410bcb94ad14b3fad1c38b0434ed356160d90a564414244514ab07550d1420` | `archive/live-edge-functions-2026-12-07/sync-kyoteibiyori-race-f-data/index.ts` |
| probe-kyoteibiyori-f-source | 6 | `79e62697f0be4acd221479f42144fc01db57971c9e71675e474dbc408e84a84b` | `archive/live-edge-functions-2026-12-07/probe-kyoteibiyori-f-source/index.ts` |
| import-motor-history-range | 9 | `12a1e18a4da97047c5eb040ec5811afa8f485ab0314ffe9718b701fd51b29d8c` | `archive/live-edge-functions-2026-12-07/import-motor-history-range/index.ts` |
| import-racer-history-csv | 4 | `159d427b79773611f547d3afcbb4f218c22698f5e75b9e8281112a4d30345f57` | `archive/live-edge-functions-2026-12-07/import-racer-history-csv/index.ts` |
| sync-official-venue-status | 2 | `87089c2f2a7fe11ad8b7aa75b666b3afa9c479113366020d250a5d08ba04291d` | `archive/live-edge-functions-2026-12-07/sync-official-venue-status/index.ts` |
| backfill-weather-history | 2 | `5609c5a93933a8c255f7d89bdf69bf2f7225d99097f0384bd9a2b06f5b36f722` | `archive/live-edge-functions-2026-12-07/backfill-weather-history/index.ts` |
| auto-collect-original-exhibition | 4 | `def4bc6f48c02fcac61ce870f66a5b43295299de0da4ea643911a8e61960a57c` | `archive/live-edge-functions-2026-12-07/auto-collect-original-exhibition/index.ts` |
| auto-import-motor-history | 1 | `ec10dfa33a533d0b0122702cba880f9f6a32ee88383a2d4abe0f5b11a4403701` | `archive/live-edge-functions-2026-12-07/auto-import-motor-history/index.ts` |
| backfill-racer-f-history | 5 | `0183c7edf1394cfd8476700287ed9e7dac92e9f8c0e64933adc3c3650c259598` | `archive/live-edge-functions-2026-12-07/backfill-racer-f-history/index.ts` |
| sync-motor-maintenance | 11 | `95a1e2e7e13f864dc11768b8e4e4720673fa3d590a56aed09b413dd05d486605` | `archive/live-edge-functions-2026-12-07/sync-motor-maintenance/index.ts` |
| backfill-race-grade-history | 4 | `d625922400ee652ab30a21855e4b78559d382bd3c20f306a309b7debd117a537` | `archive/live-edge-functions-2026-12-07/backfill-race-grade-history/index.ts` |
| sync-kyoteibiyori-f-data | 5 | `0ae63d9be1abdbe056b8a543cd075e319e8cc96671cd438124dc912205964c02` | `archive/live-edge-functions-2026-12-07/sync-kyoteibiyori-f-data/index.ts` |
| probe-closing-odds | 3 | `77e11e344d859bd82787ca46c37d717b179fd24e314bc730aeec6d9c9bfee41a` | `archive/live-edge-functions-2026-12-07/probe-closing-odds/index.ts` |
| get-race-odds | 18 | `6252f4411bd2fea540657304a7a8a1690dff41c7a5395ffc9b74a68f451e9f2a` | `archive/live-edge-functions-2026-12-07/get-race-odds/index.ts` |
| run-prediction-backtest | 1 | `65918e30985f79d80364a3e50a36632fe56d9d5ec796882690a9f11f422dbeb3` | `archive/live-edge-functions-2026-12-07/run-prediction-backtest/index.ts` |

## 検証結果
- 本番側から各関数のソースを再取得し、保全ブランチに保存したファイルを読み戻して比較した。
- 34本すべてで、保存した `index.ts` の内容が取得元のコードと完全一致した。
- これはソース内容の一致確認であり、実行テストや再デプロイを意味しない。
- Supabase が表示する SHA256 は取得元の識別情報として記録した。GitHub blob SHAとは別の値。

## セキュリティ上の注意
- ソースには環境変数名（例：`SUPABASE_SERVICE_ROLE_KEY`）が記載される場合があるが、環境変数に設定された秘密値そのものは取得していない。
- 外部サービスのURLやAPIエンドポイントは処理内容を再現するためのコードとして保存している。
- この保全記録は、リポジトリへのアクセス権を持つ人が閲覧できる。ブランチのアクセス権は別途管理すること。

## 変更していないもの
- 本番・開発用 Supabase のデータと設定
- 開発用アプリの画面・機能・接続先
- 本番で稼働している Edge Function のコード・バージョン・設定
- 本番公開状態

**重要：** このブランチはソースの保管専用。保存したコードを稼働環境へ戻す操作やデプロイは行っていない。
