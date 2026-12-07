# 選手履歴の依存関係・共有化リスク調査

調査日: 2026-12-07  
対象: 本番Supabase `lampwxgrkrxjszmeodls`  
対象テーブル: `public.historical_racer_entries`  
実施範囲: 読み取りのみ。DB・アプリ・Edge Functionsへの変更なし。

## 1. 依存しているビュー

本番DBの依存関係カタログで、次の8ビューが選手履歴を参照していることを確認。

- `racer_actual_st_by_venue`
- `racer_actual_st_summary`
- `racer_course_decision_method_stats`
- `racer_course_decision_method_stats_6m`
- `racer_course_decision_method_stats_6m_pre_race`
- `racer_decision_method_stats`
- `racer_f_return_performance`
- `racer_f_return_performance_detail`

確認できたビュー定義では、前半のST/決まり手集計ビューは選手履歴を登録番号・日付・コース等で集計し、SQL本文にuser_id条件がないものがある。一方、F休み明け分析ビューはF記録のuser_idと選手履歴のuser_idを結び付けて集計している。

追加で確認したビュー設定:
- `racer_actual_st_by_venue`、`racer_actual_st_summary`、`racer_decision_method_stats`、F休み明け2ビューは `security_invoker=true`。
- authenticated向けSELECT権限はF休み明け2ビューで確認。その他の上記ビューはauthenticated向けSELECT権限なし。
- したがって、ビュー定義にuser_id条件が見えないことだけで、他ユーザーのデータが見えるとは判断しない。ビューの実行権限、基礎テーブルRLS、呼び出し関数を合わせて確認する必要がある。

## 2. 依存している関数/RPC

本番DBの関数本文から、次の関数が選手履歴を直接参照していることを確認。

- `get_racer_average_st_periods_pre_race(date, text[])`
- `get_racer_course1_trait(text)`
- `get_racer_course_attack_traits(text)`
- `get_racer_course_decision_method_stats_6m_pre_race(date, text[])`
- `get_venue_motor_recent_runs(smallint, date, date, smallint, integer[])`
- `get_venue_motor_stats(smallint, date, date, integer[])`
- `sync_historical_f_incident()`
- `sync_historical_racer_f_incident()`

ユーザー分離に関する確認:
- 上記のST期間集計、1コース特性、コース攻め特性、モーター履歴参照関数は、現状のSQL本文で `auth.uid()` と `user_id` を使って対象ユーザーを限定している。
- `get_racer_course_decision_method_stats_6m_pre_race` はSECURITY DEFINERだが、SQL本文に `h.user_id = auth.uid()` がある。共有データへ切り替える際は、認証ユーザーの絞り込みを残したまま共通データを読ませる設計にはできないため、権限と返却対象を含めて再設計が必要。
- モーター集計関数はモーター履歴と選手履歴を同じuser_idで結合している。共通履歴化する場合、ユーザーID結合を共通キー結合へ変更する対象になる。
- F連動関数は履歴行のuser_idをそのまま `racer_f_incidents` に引き継ぐ。F情報のうち公式記録と個人の手入力を分けないまま共通化してはならない。

## 3. トリガー・制約・索引・RLS

確認できたトリガー:
- `trg_sync_historical_f_incident` → `sync_historical_f_incident()`
- 選手マスター同期トリガーは前回調査で確認済み（`sync_racer_master_from_source()`）。

確認できた主な制約:
- 主キー: `id`
- 一意制約: `(user_id, race_date, venue_code, race_no, lane)`
- コース・着順・艇番は1〜6、レース番号は1〜12、場コードは1〜24の範囲チェック。

確認できた主な索引:
- 選手登録番号＋日付
- ユーザー＋レース日・場・レース・艇番
- ユーザー＋場・実コース・日付
- ユーザー＋選手登録番号＋級別＋日付

RLS:
- RLS有効。
- 現在のポリシーは `auth.uid() = user_id` で、本人の行だけを管理できる設定。

## 4. 共通化設計への影響

このテーブルを単純に「user_idをなくした同名テーブル」に置き換えると、少なくとも次の既存機能に影響する。

1. 選手の平均ST（直近10走・30/90/180日）
2. 選手のコース別決まり手率・攻め特性
3. 1コース選手の負け方分類
4. モーターの直近使用履歴・成績集計
5. F事故記録の自動同期
6. 選手マスターへの自動同期
7. 8つの集計ビューとそれを呼び出す画面/API

よって共通化時は、共通の公式選手履歴を読み取る新しい経路を作り、既存の個人履歴・F入力・予想データはそのまま残す。画面/RPCの切替は機能ごとに行い、同じ集計値が出ることを確認してから進める。

## 5. 次の安全な作業

- `racer_master` の作成・更新トリガーと全参照先を同じ粒度で調査する。
- F情報テーブルの制約・入力元・公式データと手入力データの区別を確認する。
- 選手履歴とモーター履歴を横断する関数・画面の読み取り経路を照合する。
- 復元用SQLはレビュー資料としてのみ作成し、現時点ではDBへ適用しない。

## 6. 安全確認

今回実施したのは本番DBのシステムカタログ・関数定義・ビュー定義のSELECTのみ。  
以下は実施していない:
- テーブル/列/制約/ポリシーの変更
- データの追加・更新・削除
- マイグレーション適用・ブランチのリセット
- Edge Functionの変更・再デプロイ
- アプリ画面・接続先の変更

現行の開発アプリと本番データに変更はない。
