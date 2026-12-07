# 開発用アプリの現状保存チェックリスト（2026-12-07）

## この記録の目的
現在の開発用アプリを壊さず、将来の共通データ化・本番移行に備えるための「変更前の基準点」を記録する。これは確認記録であり、アプリやデータベースの設定変更ではない。

## 2026-12-07 時点で確認できたこと

- GitHub リポジトリ：`Suijin-BoatLab/boat-motor-lab`
- 作業対象ブランチ：`development`
- 確認できた最新コミット：`b0382101eda14399ca575aeeebd5e31e224dcee3`
  - メッセージ：Publish latest race analysis and results sync updates
- 保全用ブランチ：`backup/pre-shared-data-foundation-20261207` が存在することを確認。
- 開発用ブランチの `index.html` を読み取り確認。
  - Git blob SHA：`0517dc4ede40d4240e597e13ec5b8b861489a0ce`
  - ファイルは BOAT MOTOR LAB の画面本体。
  - 先頭部分に現在のダーク系配色・画面構成があることを確認。
  - 現在のアプリが本番 Supabase URL `https://lampwxgrkrxjszmeodls.supabase.co` を参照していることは、今回までの調査で確認済み。ここは切り替えていない。
- 統合設計書：`docs/shared-data-unified-design-and-safe-migration-roadmap-2026-12-07-ja.md`
- データ項目・キー・品質設計書：`docs/shared-data-field-key-quality-design-2026-12-07-ja.md`
- F・ペナルティ・整備・気象・展示データ調査書：`docs/shared-data-f-penalty-maintenance-weather-exhibition-2026-12-07-ja.md`

## 変更前に必ず確認する項目

- [ ] 作業開始時に `development` の最新コミットを再確認する。
- [ ] `backup/pre-shared-data-foundation-20261207` が残っていることを確認する。
- [ ] 変更対象ファイルと変更理由を先に明示する。
- [ ] 変更前後のファイル差分を確認する。
- [ ] 開発用アプリの表示・予想・履歴・オッズ・結果表示に影響がないか確認する。
- [ ] Supabase 接続先を変更していないことを確認する。
- [ ] 個人データ（購入・ポイント・会員情報・個人メモ・個人検証）を共通データへ混ぜていないことを確認する。
- [ ] Edge Function の変更時は、現在稼働中のコードと保存済みソースの一致を確認する。
- [ ] 作業後に GitHub へ保存し、読み戻して内容を検証する。

## 実施してはいけないこと（明示承認が必要）

以下は、このチェックリストの作成だけでは許可されていない。

- 開発用 Supabase のリセット・削除・作り直し
- データベースへのテーブル追加・変更、データ移動、マイグレーション実行
- アプリの Supabase 接続先切り替え
- 稼働中 Edge Function の上書き・デプロイ・実行
- 本番環境への変更や公開
- 開発用アプリの既存機能の削除・置き換え

## 現時点の注意点

- 開発用アプリの画面コードは本番 Supabase に接続している。Supabase の「development」ブランチと、GitHub の「development」ブランチは別物であり、名前が同じでも同じ環境ではない。
- Supabase 側の development ブランチは、過去の確認でマイグレーション失敗状態が見つかっている。リセットや一括適用は行わない。
- 稼働中 Edge Function の一部は GitHub の開発用ソースと内容が異なる、または所定の場所にソースがない。未保存の稼働コードがある可能性を残し、確認・保全が終わるまでは上書きしない。
- この記録は確認時点のスナップショットであり、以後の変更があれば作業開始時に再確認する。

## この作業で変更していないもの

- 開発用アプリの画面・機能
- 本番・開発用 Supabase のデータ
- Supabase の接続先
- Edge Function の稼働コード・設定
- 本番公開状態

**結論：** 今回は現状保存の確認記録を追加しただけ。アプリやデータベースには手を加えていない。次の段階も、まず稼働中コードの保全確認を読み取り専用で進める。
