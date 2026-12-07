# F情報・賞典除外・整備・気象・展示計測の共有化調査（2026-12-07）

## 安全範囲
本資料は本番 Supabase のテーブル構造・件数・取得処理ソースを読み取り確認した結果。**データベース、既存データ、Edge Function、アプリは変更していない。** 新規テーブル作成、既存行の移動、関数の再デプロイも行っていない。

## 調査結果の要約

| 分野 | 現在の保存先 | 現在件数 | 現状 | 共有化の判断 |
|---|---|---:|---|---|
| 気象・水面 | historical_weather_entries | 52,974 | user_idなし。日付・場・R単位。取得元は boatraceopenapi-v1 / auto | 共通データ候補。観測時刻と取得時刻、元データを維持 |
| モーター整備・部品交換 | motor_maintenance_source_events | 8,526 | user_idなし。24場、772日分。2つの取得元 | 共通データ候補。公式発表と外部サイト由来をsourceで区別 |
| ユーザー別整備記録 | motor_maintenance_events | 0 | user_idあり。現在レコードなし | 個人入力用として維持。共通公式データに混ぜない |
| F事故・F休み | racer_f_incidents | 1,791 | user_idあり、1ユーザーに保存。取得元は公式API系とボートレース日和 | 公式取得分のみ共通先へ分離。notes等の個人記録は移さない |
| F・事故率などの選手スナップショット | racer_incident_source_snapshots | 2,774 | user_idあり、1ユーザーに保存。3種類のボートレース日和取得元 | 共通化候補。ただし取得時点のスナップショットとして保持し、現在値で過去値を上書きしない |
| 賞典除外・出走表上の処分情報 | racer_shobugake_source_snapshots | 0 | user_idあり。取得処理は存在するが現テーブルは空 | 共有化前に実データ取得テストと項目・状態の意味確認が必要 |
| 展示計測の取得確認 | original_exhibition_collection_checks | 46,204 | user_idあり、1ユーザーに保存。saved 43,910 / race_not_found 1,788 / error 386 / unsupported_metrics 120 | 個人の収集ジョブ履歴と、場ごとの公式計測可否マスターを分ける |
| 場ごとの展示計測可否 | venue_original_exhibition_capabilities | 24 | user_idなし。24場分 | 共通マスター候補 |
| モーター・ボート世代 | venue_equipment_generations | 24 | user_idなし。24場分 | 共通マスター候補 |

## 実際の取得・保存処理

### F情報
- sync-kyoteibiyori-f-data v5 はボートレース日和のF休み期間一覧を取得し、racer_f_incidents に user_id を付けて保存する。
- 同処理は racer_incident_source_snapshots にも保存する。現コードでは user_id + 登録番号 + source_name 単位で更新するため、同一ソースの過去取得履歴をすべて残す時系列スナップショット方式ではない。
- sync-kyoteibiyori-race-f-data v3 は出走表詳細から現在F・未消化F・前期F・事故点・事故率等を取得し、選手マスターに紐づく user_id で同じスナップショット表へ保存する。
- backfill-racer-f-history v5 は racer_master の user_id を使って選手履歴を補完する。
- 共通化時は「公式に確認されたF事故イベント」と「ある時点で取得した選手のF集計値」を分ける。F事故イベントは登録番号・事故日・場・R・艇番等をキー候補とし、同一事故の重複判定を別途検証する。集計スナップショットは取得時刻を含む履歴として保持する。
- notes、ユーザー入力の補足、個人判定は共通先へコピーしない。

### 賞典除外・出走表処分情報
- sync-kyoteibiyori-shobugake-data v3 は日付・場・R・登録番号・艇番・賞典除外テキスト・分類・取得元URL・元データを保存する。
- 現テーブルは0件。処理コードがあることと、実データが正常に取得できていることは別。共通化対象に確定する前に、実際の開催データで取得結果・表記揺れ・取消/欠場との区別を確認する。
- 共有化時の候補キーは race_date + venue_no + race_no + racer_registration_no + source_name。重複と複数更新の扱いを検証する。

### モーター整備・部品交換
- sync-motor-maintenance v11 はボートレース日和の日別データと boatraceopenapi preview の2系統から情報を取得する。
- motor_maintenance_source_events は user_idなしで、場・モーター番号・整備日・内容・登録番号（空の場合あり）を使って重複更新する。
- 取得元は kyoteibiyori_daily 1,736件、boatraceopenapi_preview 6,790件。
- 公式直前情報の交換部品・プロペラ交換と、外部サイト由来の整備情報を source で分けて残す。元URL・source_payload を維持する。
- motor_maintenance_events は user_id付きの個人用テーブルで0件。将来ユーザー入力の整備メモを保存する場合も共通公式記録とは別にする。
- 登録番号が欠ける場合は選手名だけで結合せず、モーター番号・場・日付・内容等を使った慎重な照合が必要。

### 気象・水面
- auto-sync-weather-current v1 は boatraceopenapi preview から風速・風向番号・波高・天候番号・気温・水温・観測時刻を取得し、historical_weather_entries に保存する。
- テーブルには user_id がなく、日付 + 場 + R が一意キー。
- 取得元は boatraceopenapi-v1 が51,320件、boatraceopenapi-v1-auto が1,654件。
- 取得時刻と実際の観測時刻を混同しない。レース直前の値と、過去の代表値を同一扱いにしない。取得できない項目はNULLのまま保持する。

### 展示タイム・直線・回り足等
- collect-original-exhibition v6 と backfill-original-exhibition v3 は BOATCAST から展示・展示ST・1周・半周・回り足・直線等を取得する。
- 現在 historical_motor_entries に user_id付きで保存し、艇番を含むキーで更新する。個別の収集確認も original_exhibition_collection_checks に user_id付きで保存する。
- 江戸川は BOATCAST のオリジナル展示計測を公開しない旨がコード内に明記されている。
- 場ごとの計測可否は venue_original_exhibition_capabilities（24場、user_idなし）に別管理されている。計測不可と取得失敗を区別し、未提供を0秒として扱わない。
- 共有先には公式計測値だけを入れ、個人の調整・主観値・入力メモを入れない。

## 推奨する共通化区分
1. **そのまま共通データ候補**：historical_weather_entries、motor_maintenance_source_events、venue_original_exhibition_capabilities、venue_equipment_generations、official_venue_status。
2. **個人保存先から公式情報を切り分ける必要あり**：racer_f_incidents、racer_incident_source_snapshots、historical_motor_entries、original_exhibition_collection_checks。
3. **実データの正常取得を確認してから判断**：racer_shobugake_source_snapshots（現在0件）。
4. **個人専用のまま維持**：motor_maintenance_events のユーザー入力、notes・主観評価・予想や購入に関する記録。

## 移行時の検証と戻し方
- 既存テーブルを削除・改名・一括更新しない。共通保存先を追加して並行保存する。
- 最初は少量の日付・数場に限定し、件数・キー重複・登録番号・日付・場・R・元データを照合する。
- F情報はイベント重複、未消化期間、集計時点を検証。賞典除外は欠場・選手責任の返還・その他の処分と混同しない。
- 整備情報はsourceごとの件数と同一イベント重複、展示情報は計測不可・未発表・取得失敗の区別、気象は観測時刻を照合する。
- 共通先への保存と複数ユーザー相当の読み取りを検証後、画面読込先を段階的に切替える。旧読込先は検証完了まで残し、問題があれば画面側を旧読込先へ戻せる状態を維持する。
- 現在の開発ブランチのmigration不整合は別問題として扱い、既存migrationの一括適用・DBリセットはしない。

## 確認した稼働中処理
backfill-racer-f-history v5、sync-motor-maintenance v11、sync-kyoteibiyori-f-data v5、sync-kyoteibiyori-shobugake-data v3、sync-kyoteibiyori-race-f-data v3、auto-sync-weather-current v1、collect-original-exhibition v6、backfill-original-exhibition v3。
