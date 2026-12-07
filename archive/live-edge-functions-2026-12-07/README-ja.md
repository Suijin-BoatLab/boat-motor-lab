# 稼働中 Edge Function ソース保全記録（2026-12-07）

## 目的
本番 Supabase で現在稼働している処理のうち、GitHub の開発用ソースと一致しない、または所定の場所にソースがなかったものを、稼働中の内容のまま別ブランチへ保全する。

## 保存先
- リポジトリ：`Suijin-BoatLab/boat-motor-lab`
- 保全専用ブランチ：`archive/live-edge-functions-20261207`
- 開発用ブランチ `development` には保存していない。
- 保全元：本番 Supabase プロジェクト `lampwxgrkrxjszmeodls`
- 取得方法：読み取りのみ。処理の実行・再デプロイはしていない。

## 保存した稼働コード

| 処理名 | 稼働バージョン | Supabase SHA256 | 保存先 |
|---|---:|---|---|
| sync-racer-profiles | 4 | 1187018f042a4d07829a2ef87e03659ffc590dc05119cc5fdfbf0f2a5ac3e8fc | archive/live-edge-functions-2026-12-07/sync-racer-profiles/index.ts |
| get-race-odds | 18 | 6252f4411bd2fea540657304a7a8a1690dff41c7a5395ffc9b74a68f451e9f2a | archive/live-edge-functions-2026-12-07/get-race-odds/index.ts |
| sync-official-venue-status | 2 | 87089c2f2a7fe11ad8b7aa75b666b3afa9c479113366020d250a5d08ba04291d | archive/live-edge-functions-2026-12-07/sync-official-venue-status/index.ts |
| auto-sync-race-results | 27 | 6a0ab27119e26dc1a0b8396709aae872ff3965c52b12d30a95175b57938b5da7 | archive/live-edge-functions-2026-12-07/auto-sync-race-results/index.ts |
| sync-race-results | 14 | 730b6207e57a6e32ea127de096a36cd38288251162cb74f7041335a12bc080c0 | archive/live-edge-functions-2026-12-07/sync-race-results/index.ts |
| backfill-race-history | 3 | 67c94cc6debd925e4d12629259df7a509f2bbdd094e5d578ecc6d258426f107f | archive/live-edge-functions-2026-12-07/backfill-race-history/index.ts |
| run-prediction-backtest | 1 | 65918e30985f79d80364a3e50a36632fe56d9d5ec796882690a9f11f422dbeb3 | archive/live-edge-functions-2026-12-07/run-prediction-backtest/index.ts |

## 安全確認
- 取得した7本のコードを、APIキーらしい固定文字列・パスワード・トークン形式について確認した。
- 上記の機密情報に該当する固定値は検出されなかった。
- `SUPABASE_SERVICE_ROLE_KEY` などの環境変数名はコードに存在するが、実際の秘密値は取得・保存していない。
- 外部サイトのURLは接続先としてのコードであり、認証情報ではない。

## まだ保全できていないもの
- 今回は本番で稼働中の全 Edge Function ではなく、差分・未保存の可能性が高い7本を優先した。
- 他の稼働関数は、GitHub 開発用ソースとの照合を続ける必要がある。
- 取得時点のスナップショットであり、その後の稼働コード更新は含まれない。

## 変更していないもの
- 本番・開発用 Supabase のデータ、設定、関数の稼働状態
- 開発用アプリのコードと接続先
- 本番公開状態

**重要：** このブランチは復元・比較のための保管場所。ここに保存したコードを稼働環境へ戻す、またはデプロイする操作は行っていない。
