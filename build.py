"""把 src/app.js 与本地依赖打包，并内联进 index.html，生成可直接双击打开的单文件页面。

用法：python build.py
"""
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).parent

def main() -> int:
    bundle = ROOT / "dist" / "app.iife.js"
    bundle.parent.mkdir(exist_ok=True)

    npx = "npx.cmd" if sys.platform == "win32" else "npx"
    cmd = [
        npx, "--yes", "esbuild@0.24.0", "src/app.js",
        "--bundle", "--format=iife", f"--outfile={bundle}",
        "--alias:three=./libs/three/build/three.module.js",
        "--alias:three/addons=./libs/three/examples/jsm",
        "--alias:@mediapipe/tasks-vision=./libs/mediapipe/tasks-vision.js",
        "--log-level=warning",
    ]
    print("· 打包脚本 ...")
    if subprocess.run(cmd, cwd=ROOT).returncode != 0:
        print("打包失败")
        return 1

    code = bundle.read_text(encoding="utf-8")
    # 防止内联后出现 </script> 提前闭合
    code = code.replace("</script>", "<\\/script>")
    # 构建时间戳：页面用 ?fresh 打开时会弹出来，方便判断看到的是不是这一版
    code = code.replace("__BUILD_STAMP__", datetime.now().strftime("%m-%d %H:%M"))

    template = (ROOT / "template.html").read_text(encoding="utf-8")
    html = template.replace("<!--APP_BUNDLE-->", "<script>\n" + code + "\n    </script>")
    (ROOT / "index.html").write_text(html, encoding="utf-8")

    print(f"· 完成：index.html  {len(html) / 1024:.0f} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
