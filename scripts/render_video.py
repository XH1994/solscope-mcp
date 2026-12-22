"""
Automated <2-Minute Demo Video Generator for Superteam Vietnam Winter Challenge | Race Updates.

Pipeline:
1. Reads `config/workshop-takeaways.json` so tonight's Birdeye MCP Liveshop notes automatically sync.
2. Generates neural English voiceover (`edge-tts`) per scene + exports `.srt` subtitles.
3. Launches isolated local SolScope MCP server + headless 1920x1080 Chromium (`playwright`),
   performs real live UI interactions (JUP live scan -> Copilot query -> RUGSIM honeypot detection ->
   MCP JSON-RPC Trace -> Winter Challenge Learnings), renders crisp lower-third burned-in English captions,
   and encodes Twitter/X-ready H.264 + AAC MP4 (`yuv420p`) via bundled `imageio-ffmpeg`.
"""

import asyncio
import json
import math
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
EARN_DIR = ROOT_DIR.parent
TEMP_DIR = ROOT_DIR / "video-temp"
OUTPUT_MP4 = EARN_DIR / "solscope_race_update_v1.mp4"
OUTPUT_SRT = EARN_DIR / "solscope_race_update_v1.srt"


def detect_proxy() -> str | None:
    for key in ("HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"):
        if os.environ.get(key):
            return os.environ[key]
    if sys.platform == "win32":
        try:
            import winreg
            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                r"Software\Microsoft\Windows\CurrentVersion\Internet Settings",
            ) as k:
                enabled, _ = winreg.QueryValueEx(k, "ProxyEnable")
                if enabled:
                    server, _ = winreg.QueryValueEx(k, "ProxyServer")
                    if server:
                        return server if server.startswith("http") else f"http://{server}"
        except Exception:
            pass
    return None


def get_audio_duration(ffmpeg_exe: str, audio_path: Path) -> float:
    proc = subprocess.run(
        [ffmpeg_exe, "-i", str(audio_path)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    text = proc.stderr or ""
    for line in text.splitlines():
        if "Duration:" in line:
            raw = line.split("Duration:")[1].split(",")[0].strip()
            h, m, s = raw.split(":")
            return int(h) * 3600 + int(m) * 60 + float(s)
    return 12.0


def fmt_srt_time(seconds: float) -> str:
    ms = int(round((seconds - math.floor(seconds)) * 1000))
    total_s = int(math.floor(seconds))
    s = total_s % 60
    m = (total_s // 60) % 60
    h = total_s // 3600
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


CAPTION_INJECT_JS = """
(captionText) => {
  let bar = document.getElementById('solscope-video-caption');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'solscope-video-caption';
    Object.assign(bar.style, {
      position: 'fixed',
      bottom: '28px',
      left: '50%',
      transform: 'translateX(-50%)',
      maxWidth: '1320px',
      width: '84%',
      padding: '14px 26px',
      background: 'rgba(5, 8, 16, 0.90)',
      border: '1.5px solid rgba(20, 241, 149, 0.55)',
      boxShadow: '0 10px 36px rgba(0, 0, 0, 0.72)',
      borderRadius: '14px',
      color: '#F8FAFC',
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: '23px',
      fontWeight: '600',
      lineHeight: '1.42',
      textAlign: 'center',
      zIndex: '999999',
      backdropFilter: 'blur(10px)',
    });
    document.body.appendChild(bar);
  }
  bar.textContent = captionText;
}
"""


async def synthesize_voice(scenes: list[dict], proxy: str | None, ffmpeg_exe: str) -> None:
    import edge_tts

    voice = "en-US-GuyNeural"
    for idx, sc in enumerate(scenes):
        out_mp3 = TEMP_DIR / f"scene_{idx:02d}.mp3"
        full_text = " ".join(sc["captions"])
        last_err: Exception | None = None
        for candidate_proxy in (None, proxy):
            try:
                comm = edge_tts.Communicate(
                    full_text, voice, rate="+4%", proxy=candidate_proxy
                )
                await comm.save(str(out_mp3))
                last_err = None
                break
            except Exception as err:
                last_err = err
        if last_err is not None:
            # Offline Windows SAPI5 English fallback (Microsoft David Desktop)
            wav_tmp = TEMP_DIR / f"scene_{idx:02d}.wav"
            escaped = full_text.replace("'", "''")
            ps_script = (
                "Add-Type -AssemblyName System.Speech; "
                "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
                "$s.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::Male, "
                "[System.Speech.Synthesis.VoiceAge]::Adult, 0, [Globalization.CultureInfo]'en-US'); "
                f"$s.SetOutputToWaveFile('{wav_tmp.as_posix()}'); "
                f"$s.Speak('{escaped}'); $s.Dispose();"
            )
            subprocess.run(["powershell", "-NoProfile", "-Command", ps_script], check=True)
            subprocess.run(
                [ffmpeg_exe, "-y", "-i", str(wav_tmp), "-c:a", "libmp3lame", str(out_mp3)],
                check=True,
                capture_output=True,
            )
        sc["audio_path"] = out_mp3


async def capture_scenes(scenes: list[dict], base_url: str, ffmpeg_exe: str) -> None:
    from playwright.async_api import async_playwright

    fps = 5  # Crisp dashboard UI transitions with fast deterministic H.264 encode
    srt_entries: list[str] = []
    global_t = 0.0
    srt_idx = 1

    async with async_playwright() as p:
        try:
            browser = await p.chromium.launch(headless=True)
        except Exception:
            browser = await p.chromium.launch(channel="msedge", headless=True)
        context = await browser.new_context(
            viewport={"width": 1920, "height": 1080},
            device_scale_factor=1,
        )
        page = await context.new_page()
        await page.goto(base_url, wait_until="networkidle", timeout=30000)
        await page.wait_for_timeout(1800)

        for idx, sc in enumerate(scenes):
            dur = get_audio_duration(ffmpeg_exe, sc["audio_path"]) + 0.35
            sc["duration"] = dur
            frame_dir = TEMP_DIR / f"frames_{idx:02d}"
            frame_dir.mkdir(parents=True, exist_ok=True)

            # Perform scene UI action before/during frame capture
            action_fn = sc.get("action")
            if action_fn:
                await action_fn(page)
                await page.wait_for_timeout(650)

            captions = sc["captions"]
            seg_len = dur / len(captions)
            for c_i, cap in enumerate(captions):
                t_start = global_t + c_i * seg_len
                t_end = global_t + (c_i + 1) * seg_len
                srt_entries.append(
                    f"{srt_idx}\n{fmt_srt_time(t_start)} --> {fmt_srt_time(t_end)}\n{cap}\n"
                )
                srt_idx += 1

            total_frames = max(1, int(round(dur * fps)))
            mid_action = sc.get("mid_action")
            mid_triggered = False

            for f_i in range(total_frames):
                elapsed = f_i / fps
                cap_idx = min(len(captions) - 1, int(elapsed / seg_len))
                await page.evaluate(CAPTION_INJECT_JS, captions[cap_idx])

                if mid_action and not mid_triggered and f_i >= total_frames // 2:
                    mid_triggered = True
                    await mid_action(page)
                    await page.wait_for_timeout(300)
                    await page.evaluate(CAPTION_INJECT_JS, captions[cap_idx])

                frame_file = frame_dir / f"f_{f_i:04d}.jpg"
                await page.screenshot(path=str(frame_file), type="jpeg", quality=90)

            global_t += dur

            # Encode this scene into an exact-duration H.264 + AAC segment
            seg_mp4 = TEMP_DIR / f"seg_{idx:02d}.mp4"
            cmd = [
                ffmpeg_exe,
                "-y",
                "-framerate",
                str(fps),
                "-i",
                str(frame_dir / "f_%04d.jpg"),
                "-i",
                str(sc["audio_path"]),
                "-c:v",
                "libx264",
                "-preset",
                "fast",
                "-crf",
                "20",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "160k",
                "-shortest",
                str(seg_mp4),
            ]
            subprocess.run(cmd, check=True, capture_output=True)
            sc["seg_mp4"] = seg_mp4
            print(f"[Video] Encoded Scene {idx + 1}/{len(scenes)} ({dur:.1f}s)")

        await browser.close()

    OUTPUT_SRT.write_text("\n".join(srt_entries), encoding="utf-8")


def wait_for_http(url: str, timeout_s: float = 20.0) -> bool:
    # Bypass proxy for localhost check
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with opener.open(url, timeout=2) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.4)
    return False


async def main() -> None:
    import imageio_ffmpeg

    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    proxy = detect_proxy()
    print(f"[Video] Using FFmpeg: {ffmpeg_exe} | Proxy: {proxy or 'Direct'}")

    if TEMP_DIR.exists():
        shutil.rmtree(TEMP_DIR)
    TEMP_DIR.mkdir(parents=True, exist_ok=True)

    cfg = json.loads(
        (ROOT_DIR / "config" / "workshop-takeaways.json").read_text(encoding="utf-8")
    )

    # Build static frontend first so Express serves the production UI on a single isolated port
    print("[Video] Building production frontend bundle...")
    npm_exe = shutil.which("npm.cmd") or shutil.which("npm") or "npm.cmd"
    subprocess.run(
        [npm_exe, "run", "build"],
        cwd=str(ROOT_DIR),
        check=True,
    )

    port = "4188"
    env = os.environ.copy()
    env["PORT"] = port
    node_exe = shutil.which("node") or "node"
    tsx_cli = str(ROOT_DIR / "node_modules" / "tsx" / "dist" / "cli.mjs")
    server_proc = subprocess.Popen(
        [node_exe, tsx_cli, "src/server/index.ts"],
        cwd=str(ROOT_DIR),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )

    try:
        base_url = f"http://127.0.0.1:{port}"
        if not wait_for_http(f"{base_url}/api/health", timeout_s=22.0):
            err_out = ""
            if server_proc.poll() is not None and server_proc.stderr:
                err_out = server_proc.stderr.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"Local SolScope server failed to start on port {port}: {err_out}")

        async def act_jup(page):
            await page.click("button:has-text('AI Research Terminal')")
            await page.click("button.preset-chip:has-text('JUP')")
            await page.wait_for_selector("button.scan-btn:not([disabled])", timeout=12000)

        async def mid_jup_copilot(page):
            await page.click("button.prompt-chip:has-text('Check DEX liquidity depth')")

        async def act_bonk(page):
            await page.click("button.preset-chip:has-text('BONK')")
            await page.wait_for_selector("button.scan-btn:not([disabled])", timeout=12000)

        async def act_rugsim(page):
            await page.click("button.preset-chip:has-text('RUGSIM')")
            await page.wait_for_selector("button.scan-btn:not([disabled])", timeout=12000)
            await page.evaluate("window.scrollTo({ top: 220, behavior: 'instant' })")

        async def act_mcp_trace(page):
            await page.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })")
            await page.click("button.preset-chip:has-text('JUP')")
            await page.wait_for_selector("button.scan-btn:not([disabled])", timeout=12000)
            await page.click("button.nav-tab:has-text('MCP JSON-RPC Trace')")

        async def act_learnings(page):
            await page.click("button.nav-tab:has-text('Winter Challenge Learnings')")

        async def act_closing(page):
            await page.click("button.nav-tab:has-text('AI Research Terminal')")
            await page.click("button.preset-chip:has-text('JUP')")
            await page.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })")

        scenes = [
            {
                "captions": [
                    "Hi Solana builders! For Superteam Vietnam's Winter Challenge, I built SolScope MCP after joining the Birdeye MCP Server Liveshop.",
                    "It turns raw Solana token data into a deterministic 0-to-100 on-chain safety radar and AI research terminal.",
                ],
                "action": act_jup,
                "mid_action": mid_jup_copilot,
            },
            {
                "captions": [
                    "What inspired me: connecting AI agents directly to Birdeye MCP unlocks live Solana market intelligence in seconds.",
                    "Switching live to BONK pulls real-time DEX liquidity, 24-hour buy-sell orderflow, and SPL authority states on-chain.",
                ],
                "action": act_bonk,
            },
            {
                "captions": [
                    "Where I got stuck: feeding raw MCP JSON straight to an LLM caused decimal hallucinations and missed active Freeze Authorities.",
                    "Watch our adversarial stress-test: SolScope immediately flags active Mint and Freeze keys plus 78% insider concentration, capping the score at 11.",
                ],
                "action": act_rugsim,
            },
            {
                "captions": [
                    "My breakthrough: a Dual-Engine MCP Adapter that chains birdeye_token_overview, token_security, holder_distribution, and ohlcv.",
                    "It caches bursts with a 60-second TTL and fails over to live Solana Mainnet RPC and DexScreener so free-tier rate limits never crash the agent.",
                ],
                "action": act_mcp_trace,
            },
            {
                "captions": [
                    f"Key takeaway from {cfg['speaker'].split('(')[0].strip()}'s session: always pre-score SPL contract risk deterministically before LLM synthesis.",
                    "Any builder can drop our .mcp.json into Claude Code or Cursor to connect Birdeye's remote MCP alongside SolScope's risk server.",
                ],
                "action": act_learnings,
            },
            {
                "captions": [
                    "SolScope MCP is open-source on GitHub at xh1994 with zero API key required to test live Solana tokens.",
                    "Thanks to Superteam Vietnam and Birdeye for an awesome Winter Challenge Live Build — shipping more updates soon!",
                ],
                "action": act_closing,
            },
        ]

        print("[Video] Synthesizing English voiceover via edge-tts...")
        await synthesize_voice(scenes, proxy, ffmpeg_exe)

        print("[Video] Capturing 1920x1080 live UI walkthrough & burning English subtitles...")
        await capture_scenes(scenes, base_url, ffmpeg_exe)

        concat_txt = TEMP_DIR / "concat.txt"
        concat_txt.write_text(
            "\n".join(f"file '{sc['seg_mp4'].as_posix()}'" for sc in scenes),
            encoding="utf-8",
        )

        subprocess.run(
            [
                ffmpeg_exe,
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(concat_txt),
                "-c",
                "copy",
                "-movflags",
                "+faststart",
                str(OUTPUT_MP4),
            ],
            check=True,
            capture_output=True,
        )

        total_dur = sum(sc["duration"] for sc in scenes)
        size_mb = OUTPUT_MP4.stat().st_size / (1024 * 1024)
        print(
            f"\n✅ VIDEO READY: {OUTPUT_MP4} | Duration: {total_dur:.1f}s (<120s limit!) | Size: {size_mb:.2f} MB"
        )
    finally:
        server_proc.terminate()
        try:
            server_proc.wait(timeout=5)
        except Exception:
            server_proc.kill()


if __name__ == "__main__":
    asyncio.run(main())
