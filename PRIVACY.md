# プライバシーについて

- **カメラの映像**: パソコンの中（Chrome の中）だけで処理し、保存も送信もしません（`Iriun Webcam`・`Camo` 等で iPhone をカメラとしてつないだ場合も同じです）
- **声**: Chrome の音声認識で文字にします。端末の中で文字にする設定にしてありますが、対応していない Chrome では Google のサーバーへ送られることがあります（https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition ）
- **Claude へ送るもの**: Claude を使うとき（Claude Code のログインか API の鍵）、言葉の文字・人数・手の数・直近の場面・これまでの効き目を Anthropic へ送ります（https://www.anthropic.com/legal/privacy ）
- **記録**: `logs/` に人数・場面・言葉の文字を残します。顔や映像は残しません。`logs/` はこの置き場所に上げない設定にしてあります
- **周りの音**: マイクの音は、その場で大きさだけを測って光の動きに使います。録音も送信もしません
- **スマホから参加**: スマホから届いた言葉は、展示中の言葉と同じに扱います（記録に残り、Claude を使うときは Anthropic へ送ります）。スマホの持ち主の情報は受け取りません


