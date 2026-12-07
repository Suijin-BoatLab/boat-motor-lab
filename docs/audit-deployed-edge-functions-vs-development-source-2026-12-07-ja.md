# 稼働中Edge FunctionとGitHub開発用コードの照合（2026-12-07）

## 目的と安全範囲
本番・開発用Supabaseで稼働中のプログラムを読み取り、GitHubのdevelopmentブランチに保存されたコードと照合した。取得・比較のみであり、関数の実行、再デプロイ、DB変更、アプリ変更、Secrets変更は行っていない。

## 確認結果

| 関数 | 本番の稼働版 | GitHub developmentとの比較 |
|---|---:|---|
| auto-import-motor-history | v1 | index.tsの内容が完全一致 |
| suijin-daily-worker | v13 | index.tsの内容が完全一致 |
| get-motor-history | v2 | index.tsの内容が完全一致 |
| auto-sync-race-results | v27 | 内容に差異あり |
| backfill-race-history | v3 | 内容に差異あり |
| sync-race-results | v14 | 内容に差異あり |
| sync-racer-profiles | v4 | GitHubの想定パスにファイルがなく照合不可 |
| get-race-odds | v18 | GitHubの想定パスにファイルがなく照合不可 |
| sync-official-venue-status | v2 | GitHubの想定パスにファイルがなく照合不可 |

開発用Supabaseでも、上記の主要関数のうち存在するものは本番と同じ版番号・同じデプロイ識別情報を確認した。少なくとも今回確認した関数群では、本番と開発用の稼働内容は共通化されている。

## 差異の要点

### auto-sync-race-results
稼働中v27には、GitHub保存コードにない追加処理が含まれる。
- Boatcastから公式レースタイムを取得する処理
- 過去14日分の保存済みレース結果を補完する処理
- 既存データの一部（レースタイムやオッズ人気関連情報）を保護・引き継ぐ処理
- grade/title等の追加情報を保存する処理

GitHub側の保存コードは117行、稼働中コードは200行で、完全一致しない。したがってGitHub側のコードをそのまま再デプロイしてはいけない。

### backfill-race-history
稼働中コードとGitHub保存コードで行数・内容が異なる（稼働中7674文字、GitHub7571文字）。両者とも結果状態をfetchedとして保存する処理があるが、同一コードではない。差異の詳細を確認せずに上書きしない。

### sync-race-results
稼働中コードはGitHub保存コードより長く、Boatcastのレースタイム取得処理など追加部分が確認できる。こちらもGitHub側からの上書きは禁止。

## 今後の安全な進め方
1. 稼働中ソースを正として、差異のある関数の追加・変更箇所を個別に整理する。
2. GitHubにソースが見当たらない関数は、別の保存場所・命名・管理状況を調べる。
3. その後、稼働中コードを安全にGitHubへ保存する方法を検討する。保存先と変更内容を確認してから実施する。
4. いずれの関数も、ユーザーの明示承認なしに再デプロイしない。

## 影響
今回の作業は読み取りと比較、GitHubへの本監査文書の追加のみ。Supabaseの関数・DB・アプリの動作には変更なし。
