"""產生 App 推播用的金鑰（只需執行一次，需要 openssl）。

公開的一半寫進 docs/push-key.txt；私密的一半只放進剪貼簿，請貼到 GitHub Secret「VAPID_PRIVATE_KEY」。
重新產生會讓所有裝置的通知失效，所以已經有金鑰時要加 --force。
"""
import base64
import subprocess
import sys
from pathlib import Path

PUB = Path(__file__).resolve().parent.parent / "docs" / "push-key.txt"


def b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def main():
    if PUB.exists() and "--force" not in sys.argv:
        sys.exit("已經有金鑰了。重新產生會讓現有裝置收不到通知，確定要換請加 --force。")
    der = subprocess.run(["openssl", "ecparam", "-name", "prime256v1", "-genkey", "-noout", "-outform", "DER"],
                         check=True, capture_output=True).stdout
    # SEC1 格式：開頭 7 bytes 後是 32 bytes 私鑰，最後 65 bytes 是公鑰
    private, public = der[7:39], der[-65:]
    if der[5:7] != b"\x04\x20" or public[0] != 4:
        sys.exit("openssl 輸出的格式不符，沒有寫入任何檔案")
    subprocess.run(["pbcopy"], input=b64(private).encode(), check=True)
    PUB.write_text(b64(public))
    print("完成。私密金鑰已在剪貼簿，請直接貼到 GitHub Secret「VAPID_PRIVATE_KEY」，不要貼到別的地方。")


if __name__ == "__main__":
    main()
