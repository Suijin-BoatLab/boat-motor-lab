# 共通データ項目・キー・品質ルール設計案（2026-12-07）

## 目的と安全範囲

本番DBの実際の列、既存の一意キー、RLS（ユーザーごとの閲覧制限）、データ件数、取得元別の欠損状況を読み取り確認し、将来の共通データ保存先の設計案をまとめる。

- 本番Supabaseへの操作はSELECTのみ。
- 開発Supabaseのテーブル一覧も読み取り確認のみ。
- テーブル作成・列追加・ポリシー変更・データ移動・Edge Function変更/再配備は行っていない。
- 以下は設計案であり、実装済みではない。

## 1. 現在の本番データ量（確認時点）

| 既存テーブル | 行数 | user_idを持つ所有者数 | 共通化候補の自然キー重複 |
|---|---:|---:|---:|
| racer_master | 1,662 | 1 | 0 |
| historical_racer_entries | 314,050 | 1 | 0 |
| historical_motor_entries | 300,050 | 1 | 0 |
| race_payout_results | 52,339 | 1 | 0 |

自然キー重複は、現時点の1ユーザー内で以下のキーを使って数えた結果。
- 選手マスター: 選手登録番号
- 選手履歴: 日付・場・レース・艇番
- モーター履歴: 日付・場・レース・艇番
- 結果・払戻: 日付・場・レース

現時点で重複が0でも、将来複数ユーザーのデータを統合する時に重複しない保証にはならない。複数所有者のデータを移す前に、必ず全候補行を比較する。

## 2. 共通データにする候補項目

### A. 選手マスター

現在の `racer_master` の主要列:
- 選手登録番号 `racer_registration_no`
- 選手名 `racer_name`
- 級別 `racer_class`
- 支部 `branch`
- 登録期 `registration_term`
- 出身地 `hometown`
- 生年月日 `birth_date`
- 性別 `gender`
- 身長 `height_cm`
- 体重 `weight_kg`
- 血液型 `blood_type`
- 元データ `profile_data`
- 取得元 `profile_source`
- 最終確認時刻 `profile_checked_at`

設計案:
- 共通選手マスターの識別キーは `racer_registration_no`。
- `user_id` は共通選手情報の識別には使わない。
- 取得元・取得時刻・元データを保持する。
- お気に入り、個人メモ、個人評価などが後から追加される場合は別のユーザー別領域に置く。
- 現行の `racer_master` はそのまま残し、共通側の照合が済むまで変更しない。

品質確認:
- 現在1,662人中、1,643人はプロフィール取得元が記録済み。
- 19人はプロフィール元データが空で、プロフィール未確認。名前・級別は存在するが支部が未入力。
- 19人を削除したり、未確認のままプロフィール完成扱いにしない。後で再取得対象にする。

### B. 選手の過去出走履歴

現在の `historical_racer_entries` の主要列:
- 日付 `race_date`、場 `venue_code` / `venue_name`、レース `race_no`、艇番 `lane`
- 選手登録番号 `racer_registration_no`、選手名 `racer_name`
- 実際の進入コース `actual_course`、着順 `finish_rank`
- 本番ST `actual_st` / `actual_st_raw` / `actual_st_is_f`
- 決まり手 `decision_method`
- グレード `grade_number`、レース名 `race_title` / `race_subtitle`
- 取得元 `source_name`、元データ `source_data`、取得時刻 `imported_at`

設計案:
- 共通キー候補: `race_date + venue_code + race_no + lane`。
- 選手登録番号は選手マスターとの関連付けに使う。艇番と実際の進入コースは別項目として保持する。
- `actual_st_raw` と `actual_st_is_f` を維持し、Fを通常の数値STとして扱わない。
- 欠損値は0や仮の数値で埋めず、NULLのままにする。
- 決まり手未取得を「逃げ」等に推定して埋めない。

品質確認:
- 現在314,050行。取得元は4種類。
- 最大の `boatraceopenapi-v1-backfill` は304,422行で、決まり手が未入力の行が253,685行ある。
- 同取得元で着順が未入力4,132行、実際の進入コースが未入力530行。
- `boatrace-db.jp-api-backfill` の85行は着順85行すべて未入力、進入84行未入力、ST84行未入力、決まり手85行未入力。
- これらは「データが存在しない」と「取得元がその項目を提供していない/解析できなかった」を分けて管理する必要がある。

### C. モーター・展示履歴

現在の `historical_motor_entries` の主要列:
- 日付・場・レース・艇番: `race_date`, `venue_code`, `race_no`, `lane`
- 選手登録番号、選手名、級別
- モーター番号 `motor_number`、ボート番号 `boat_number`
- 展示タイム `exhibition_time`
- 一周 `lap_time`、半周 `half_lap_time`
- 直線 `straight_time`、回り足 `turn_time`
- 展示ST `exhibition_st`, `exhibition_st_raw`, `exhibition_st_is_f`
- 本番ST、着順、実際の進入コース
- 取得元 `source_name`、元データ `source_data`、取得時刻 `imported_at`

設計案:
- 共通キー候補: `race_date + venue_code + race_no + lane`。
- モーター番号だけをキーにしない。モーター番号は場ごとの交換・使用期間で変わり、同じ番号が異なる期間に再登場し得るため、必ずレース単位の日付・場を含める。
- 公式値と個人の手入力・補正値を分離する。個人評価や主観コメントは共通領域に含めない。
- 展示・直線・回り足・一周・半周は、それぞれ独立した欠損状態を持てるようにする。場ごとに公開項目が違うため、NULLを0として扱わない。
- 値ごとの取得元が異なる可能性を考慮し、単一の `source_name` だけで全項目の出所を決めつけない。項目別の取得元・確認時刻、または元データ内の項目別来歴を残す方式を採用する。

品質確認:
- 現在300,050行。取得元は2種類。
- `boatraceopenapi-v1+boatcast-original-exhibition` が264,904行。
  - 展示タイム欠損490、展示ST欠損483、直線欠損36,631、回り足欠損464、一周欠損21,116、半周欠損251,846。
- `boatraceopenapi-v1` が35,146行。
  - 登録番号欠損1,074、展示タイム欠損1,613、展示ST欠損1,617。
  - この取得元では直線・回り足・一周・半周は全行未取得。
- 全体で登録番号が空の行が1,074行ある。選手履歴と結び付ける際、登録番号がない行を選手名だけで自動結合しない。
- `source_data` が空の行は0件。元データを保持している点は移行時の照合に利用できる。

### D. レース結果・払戻

現在の `race_payout_results` の主要列:
- 日付・場・レース: `race_date`, `venue_code`, `race_no`
- 3連単組番 `result_combination`
- 払戻 `payout_yen`
- 人気 `popularity`
- 結果状態 `result_status`
- 決まり手 `decision_method`
- 1着選手登録番号 `winning_racer_registration_no`
- 1着コース `winning_course`
- 決まり手解析状態 `decision_parse_status`
- 取得元 `source_name`、元データ `source_data`、取得時刻 `fetched_at`

設計案:
- 共通キー候補: `race_date + venue_code + race_no`。
- `result_status` は必ず保持する。中止、順延、不成立、未公開、取得失敗、結果取得済みを区別する。
- `result_combination` と `payout_yen` がNULLでも、即座に欠損データと判断しない。中止・不成立・返還などの公式状態を確認する。
- 決まり手の解析状態と公式結果取得状態は別々に管理する。
- 元データを保持し、後日解析ルールを改善した時に再判定できるようにする。

品質確認:
- 現在52,339行。取得元は3種類。
- `boatraceopenapi-v1-backfill`: 50,737行。組番NULL 22、払戻NULL 14、人気NULL 24。
- `boatraceopenapi-v1-auto`: 1,590行。人気NULL 1。
- `boatraceopenapi-v1`: 12行。組番・払戻・人気が全12行NULL。前回調査で確認した2026-12-02のびわこ中止順延12レースに該当する。
- 22行の組番NULLは、前回の元データ確認で、14行が有効な3連単払戻なしの事故等を含む結果、8行が「不成立・返還100円」と確認済み。単純な未取得として埋めない。

## 3. 現行キーと今後のキー候補

| データ | 現行の一意キー | 共通側の候補 |
|---|---|---|
| racer_master | user_id + racer_registration_no | racer_registration_no |
| historical_racer_entries | user_id + race_date + venue_code + race_no + lane | race_date + venue_code + race_no + lane |
| historical_motor_entries | user_id + race_date + venue_code + race_no + lane | race_date + venue_code + race_no + lane |
| race_payout_results | user_id + race_date + venue_code + race_no | race_date + venue_code + race_no |
| race_odds_cache | race_date + venue_code + race_no + odds_type | 現行のまま |
| race_odds_snapshots | user_id + race key + odds_type + captured_atの検索索引 | 共通締切取得ではユーザーIDなしのレースキー＋取得時点を別設計 |

注意:
- 現行の `historical_racer_entries` と `historical_motor_entries` は一意制約に `user_id` を含む。共通化する場合は、ユーザーIDなしの一意キーを別途設定する必要がある。
- `racer_master` も現在は `user_id + racer_registration_no` が主キー。共通マスターでは登録番号単独の一意性を前提にする。
- `race_odds_snapshots` は個人の予想に紐づく取得履歴を残す。全レース共通の締切スナップショットは同じ表の既存行を上書きせず、別の共通履歴として設計する案を優先する。

## 4. 共通化しないデータ・分離する項目

- `race_records.notes`: 個人メモ
- `race_entries.subjective_feel`, `propeller_note`, `parts_exchange`, `tilt`, `body_weight`, `weight_adjustment`: 個人の入力・評価が混在し得るため、そのまま共通化しない
- 予想履歴、買い目、購入金額、払戻集計、検証結果、ポイント、会員情報、お気に入り、個人設定: ユーザー単位を維持

`race_records` / `race_entries` は公式情報と個人入力が同じ行にあるため、行全体の共通化は禁止。公式情報だけを別の共通保存先へ写す設計にする。

## 5. 移行時の照合ルール案

1. 既存行を変更せず、共通側へコピーする。
2. レースキー・艇番・選手登録番号・モーター番号・主要タイム・結果組番・払戻を照合する。
3. 同じキーに複数の値がある場合、単純に新しい値で上書きしない。
4. 公式ソースの優先順位、取得時刻、値の確定状態、NULLの意味を項目ごとに判断する。
5. 取得元が異なる値は元データと取得時刻を残し、差異一覧を作る。
6. 中止・不成立・未公開・未取得・解析不能を別状態として保持する。
7. 件数・重複・欠損・値の一致率を報告し、合格するまで画面の読み込み先を切り替えない。
8. 旧テーブルと個人データは移行後も保管し、復旧可能な状態を維持する。

## 6. RLS・閲覧権限の方針

本番の現在のポリシー確認では、`racer_master`、`historical_racer_entries`、`historical_motor_entries`、`race_payout_results` は主に `auth.uid() = user_id` のユーザー所有型。全会員向け共通データとしてそのまま読める状態ではない。

共通テーブルを作る際:
- 一般会員に必要なSELECTだけを許可する。
- 一般会員からの直接INSERT/UPDATE/DELETEは許可しない。
- 書き込みは認証・入力検証を行うサーバー処理に限定する。
- 個人テーブルの現在のRLSは維持する。
- 共通データに個人メモ・購入・予想が混ざらないことを検証する。

## 7. 次の実装前確認

実装へ進む前に、以下を確定する:
- 共通データの具体的な新テーブル名・列・型・制約
- 項目ごとの取得元優先順位と、値が衝突した時の扱い
- 公式値と個人入力値の分離範囲
- 一般会員に許可する閲覧範囲
- 新規会員と既存会員の両方で同じデータが表示される確認方法
- 旧データに戻せる手順

## 結論

既存の履歴は約30万行規模で、取得元・欠損状況・F情報・中止/不成立などの意味が混在している。したがって「1ユーザーの行をそのまま共通化」するのではなく、公式情報の出所と品質を保った共通保存先を新設し、既存行と照合しながら段階移行する。

この文書は設計案。データ移動やDB変更はまだ行っていない。
