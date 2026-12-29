# 揪喜樂・航海日誌｜Claude 接手紀錄

交接日期為 2026-12-06（台北時間）。功能基準為 `main` 的 `63c7613f8cb87387293ca48af706ffd0cf38ad40`。操作前先確認遠端 `main` 是否已有更新。這份交接紀錄描述目前運作的版本，[早期架構文件](./voyage-architecture.md)亦保留了原型與規劃背景。

## 1. Repo、正式站與部署

- GitHub repo 為 [joymusicsax/joyjesus](https://github.com/joymusicsax/joyjesus)。Cloudflare Pages 專案為 `joyjesus-web`，正式站追蹤 `main`。推送 `main` 會部署到正式站。
- [正式用戶端](https://joyjesus-web.pages.dev/liff/) · [LINE MINI App](https://miniapp.line.me/2012557389-Jfp3TUw4) · [正式管理端](https://joyjesus-web.pages.dev/liff/admin/)
- 前端為原生 HTML、CSS、ES modules，檔案在 `public/voyage/`。Cloudflare Pages Functions 在 `functions/`，伺服器共用邏輯在 `lib/`。正式 `/liff/` 由 `functions/liff/[[path]].js` 提供新版。保留舊圖文選單 `/liff/log`、`/liff/news`、`/liff/deck`。
- LINE 登入由 `public/voyage/modules/entry.js` 和 `api.js` 處理。前端取 ID token，後端驗證並比對共用 Notion 成員名冊。保留原 LINE Provider 與成員資料，頭像使用 LINE 回傳的照片。

## 2. 已部署的功能

### 首頁與聚會

- 首頁使用深色公告欄、發文區與動態流。實體公告來自近期活動，依「顯示在下一站」優先。線上公告直接取「團契系列」中台北時間今日起最近的一週。兩種公告左側顯示月／日，使用相同 💬 圖示開啟討論。
- 聚會消息上方是近期活動，列表隨內容縮短，最多四張卡片的可見高度。下方是團契聚會，取最近兩個有未過期場次的系列。入選且勾選「目前系列」的項目預設展開。每週標題下面有留言與參加，報名寫入既有 Notion 出席紀錄。一般活動的參加與加日曆沿用既有流程。
- 台北時間以曆日判定過期，當日仍顯示。每週討論使用 `#series-discussion/<seriesId>.<週次 1–5>`，一般活動使用 `#event-discussion/<eventId>`。週次是既有討論鍵，若要重新排序或重用 Notion 的週次欄位，先評估舊討論歸屬。

### 發文、討論與分享

- 動態包含亮光、代禱、歷史代禱、主題討論回應及可用的公開錄音。文字動態的發佈範圍是公開或僅限自己，代禱可匿名。主題回應會顯示內容、作者、時間和原討論串連結。
- 聚會留言分「發起討論」、「回應」、「提問」。三種可按愛心，「發起討論」另有一層串內回應與 LINE 卡片分享。舊版一般活動已有可接續的留言會沿用歷史相容規則。
- 愛心、留言數和分享使用共用元件。公開貼文發佈後彈出分享提示。動態、聚會主題、活動與個人名片已接 LINE Flex Message，透過 LIFF `shareTargetPicker()` 選好友或群組。公開貼文卡片顯示內文，匿名代禱仍顯示匿名作者。僅限自己的內容只提供複製連結。名片分享只帶入允許分享的介紹資料。
- 站內信箱與站內通知（信件、封鎖、檢舉、貼文留言通知、LINE 推播設定、督導檢舉清單）見 [inbox-notifications-spec.md](./inbox-notifications-spec.md)。
- 請求代禱（新版與舊版）的留言框可選文字或錄音，並可選公開或「只有原發文者看得到」。回覆都存在新的 `voyage:reply:` 系統，不再寫回舊的 `/api/board/replies`，舊系統的回應仍會唯讀顯示。回覆者永遠顯示名字。私密回覆只有回覆者與原發文者讀得到（列表、留言數、音檔讀取都由伺服器檢查）。舊版代禱沒有可驗證的作者帳號，只能公開回覆。作者可刪除自己的回覆，錄音回覆同時移除 KV 音檔。
- 作者可編輯或刪除自己的文字貼文、主題留言及串內回應。伺服器核對所有者，刪除時封存 Notion 頁面。缺乏可驗證作者帳號的舊版代禱沒有自助編輯入口。

### 會員、管理端與積分

- 會員中心整合個人名片、上帝亮光與我的小船。沿用舊版成員名冊、小船、大小船問卷與登船流程。船員甲板顯示任務進度，完成由實際操作或既有確認流程觸發。
- 名片顯示總積分及五維雷達圖。維度為代禱者、關懷者、動員者、服務者、教導者。現有計分以後端認列的留言為主，規則在 `lib/voyage-gifts.js`。Zoom 自動審核已依使用者指示暫緩。
- 有管理權限的會員可從會員中心右上角進入管理端。督導管理全體、船長限所屬可管理小船、發起人限自己的活動。名冊可展開既有問卷回答，後端重新驗證讀取權限。正式角色帳號仍待實測。
- AI 教練、跨帳號好友／信箱及出席計分的完整狀態請依程式與正式帳號查證。早期規劃曾描述這些功能，交接時未驗證完整正式流程。

## 3. 資料、入口與必要設定

| 項目 | 目前來源及關鍵檔案 |
| --- | --- |
| 一般活動 | Notion「團契內容」`1743602e1c81800db858f1d3cc62445c`，使用 `Name`、`Created`、`Tags`、`聚會形式`、`顯示在下一站` 等欄。入口 `/api/public/events`、`/api/event`，新增活動走 `/api/voyage/events`。 |
| 聚會提醒大卡片 | `/api/public/reminder?day=today\|tomorrow`，把那一天的一般活動與團契系列週次做成 LINE 大卡片，由 Make 排程（前一天 12:00、當天 17:00）推播到群組；`day=next` 回最近一場還沒結束的，給群組關鍵字回覆用。`lib/voyage-reminder.js`；卡片樣式與網頁分享共用 `modules/line-flex.js`。 |
| 團契系列 | [Notion 團契系列](https://app.notion.com/p/joymusic/7101de5e00e3408eb110a24215b9c21b?v=f727e47e551d429c82b9ba88c930465b)，`目前系列`、`第1週` 至 `第5週` 及每週主題。查詢用 `/api/voyage/series`，報名用 `/api/series/report`。 |
| 新版貼文、留言、愛心 | Notion「團契內容」的 `Name` 前綴 `voyage:post:`、`voyage:reply:`、`voyage:heart:`。`備註` 保存 JSON。共用後端 `lib/voyage-community.js`；前端 `community.js`、`modules/replies.js`、`post-actions.js`、`post-management.js`。 |
| 舊代禱 | 沿用 Notion「團契留言板」與回覆資料庫，入口 `/api/board`、`/api/board/replies`。舊資料的匿名及作者紀錄維持原樣。 |
| Google Sheets | 有設定才啟用。公開文字貼文同步到「公開動態」，編輯更新內容，刪除清除相應列的值。同步為背景作業，Notion 為主要資料。`lib/voyage-sheets.js`。 |
| 禱告錄音 | 新錄音二進位檔使用 Cloudflare Workers KV `VOYAGE_AUDIO`。Notion 保存作者與貼文資料。新錄音沒有到期時間，作者刪除貼文時會同時刪除 KV 音檔。草稿與舊錄音留在原瀏覽器 IndexedDB。 |

Cloudflare Pages 的設定名稱包含 `NOTION_TOKEN`、`LINE_CHANNEL_ID`、`VOYAGE_LIFF_ID`（依現有正式配置）。選用項為 `VOYAGE_EVENT_OWNER_PROPERTY`、`VOYAGE_SHEETS_ID`、`VOYAGE_SHEETS_SERVICE_ACCOUNT`。活動發起人欄必須是 Notion「團契內容」關聯到「成員名冊」的屬性。憑證值留在服務設定中。

## 4. 接手後優先驗證

1. **啟用公開錄音。** 程式已部署，交接時未能在 Cloudflare 帳號設定正式綁定。請在 Cloudflare 建立 Workers KV namespace，於 Pages 專案 `joyjesus-web` 的正式環境綁定為 `VOYAGE_AUDIO` 並重新部署。未綁定時，上傳會回傳 503，內容可留存草稿。每個錄音上限 8 MB。新錄音沒有到期時間（舊版曾帶 72 小時到期時間的錄音仍照原到期時間隱藏）。請用兩個團契帳號驗證發佈、遠端播放，以及作者刪除後無法再取音檔。既有的本機錄音不會自動上傳。
2. **驗證正式 LINE 分享。** 曾有使用者從 LINE 內開啟仍看到「目前無法開啟 LINE 卡片分享」。模擬 LIFF 已驗證 Flex payload、預覽與跳轉，正式頻道的 Share Target Picker 尚未確認。先確認正式 LIFF ID 對應的 LINE Developers 頻道已啟用 Share Target Picker，再於 iOS 或 Android 測試好友與群組收件。保留複製連結作為備用。
3. **驗證正式 Notion 與權限。** 用成員帳號確認系列、週次留言與報名確實寫入。用兩個帳號驗證不能修改彼此貼文，並測督導、船長、一般成員與活動發起人的入口和資料範圍。若正式環境啟用了 Sheets，確認編輯及刪除同步。已通過模擬資料測試，未用正式帳號寫入這些測試紀錄。
4. **部署驗收。** 基準版本的正式 JS 已與 GitHub 樹比對，未登入的錄音及貼文管理 API 已確認回傳 HTTP 401。前端可用 `python3 -m http.server 8000 --directory public` 搭配模擬 LIFF／API 測試。正式登入及 Notion 讀寫需 Pages Functions。
