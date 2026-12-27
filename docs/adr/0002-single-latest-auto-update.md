# 常に最新の1つだけが自動更新される単一運用

今後、大幅な改修を大量に繰り返す前提で、利用者の手元に複数のフォルダや古い版が散らばって迷子にならないよう、「手元の決まった1つのフォルダだけが、常に最新の1つ（`origin/main`）へ自動で揃う仕組み」を最優先の運用原則とする。

確定した3つのルール:
- **本体は強制的に最新へ揃え、自分のデータだけは守る（Q1=A）**: 起動時に `git fetch origin main` が成功したら `git checkout -f -B main origin/main` と `git reset --hard origin/main` を行い、古い作業枝残留・履歴変更・ファイル削除を含めプログラム本体を確実に最新へ揃える（オフライン等で fetch 失敗時は手元の内容で続行）。追跡外の個人データ（`media/`・`config/layout.json`・`config/show.json`・`config/learned.json`・`config/presets.json`・`config/forms/` の自作場面・`logs/`・`docs/agent/改善記録/`）は削除しない。
- **前の版が裏で動いていたら自動で止めて入れ替える（Q2=A）**: 起動前に PID ファイル（`logs/.server.pid`）および対象ポート（既定 8787）の占有プロセスを自動終了し、二重起動エラー（`EADDRINUSE`）を防ぐ。
- **確認済みの本流 `main` だけを追う（Q3=A）**: すべての改修はテストを通したうえで `main` へ統合し、手元のフォルダは常に `origin/main` だけを追従する。ZIP の再ダウンロードや手動の複雑なコマンド操作は求めない。
