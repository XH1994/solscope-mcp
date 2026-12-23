"""
Deterministic 12-FPS Demo Video Generator (v2) for Superteam Vietnam Winter Challenge | Race Updates.

Upgrades verified with Neon XHigh Auditor:
1. Per-caption `{ display, spoken }` split — crisp technical identifiers on screen, natural phonetic speech in TTS.
2. Zero-drift single-pass audio: each caption synthesized to exact WAV PCM duration, concatenated into one master audio track,
   and encoded once to AAC alongside 12-FPS 1920x1080 frames (0.00ms cumulative AAC priming drift).
3. Explicit DOM state synchronization (`data-load-seq` + `data-loaded-mint` + `data-loading="false"` + `data-selftest-ready="true"`)
   so ZERO loading spinners or stale RUGSIM data ever leak across scenes.
4. Showcases live Solana Mainnet JUP & BONK BigInt audit, RUGSIM Token-2022 permanentDelegate/25% tax detection,
   4-tool live JUP MCP JSON-RPC Trace + `.mcp.json`, live `@modelcontextprotocol/sdk` InMemoryTransport Self-Test + real TypeScript code,
   and honest Winter Challenge builder reflections.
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

JUP_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"
BONK_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"
RUG_MINT = "RugSim9999999999999999999999999999999999999"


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


def get_media_duration(ffmpeg_exe: str, media_path: Path) -> float:
    proc = subprocess.run(
        [ffmpeg_exe, "-i", str(media_path)],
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
    return 6.0


def fmt_srt_time(seconds: float) -> str:
    ms = int(round((seconds - math.floor(seconds)) * 1000))
    total_s = int(math.floor(seconds))
    if ms >= 1000:
        ms -= 1000
        total_s += 1
    s = total_s % 60
    m = (total_s // 60) % 60
    h = total_s // 3600
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


CAPTION_INJECT_JS = """
(captionText) => {
  document.body.classList.add('video-capture-mode');
  let bar = document.getElementById('solscope-video-caption');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'solscope-video-caption';
    Object.assign(bar.style, {
      position: 'fixed',
      bottom: '16px',
      left: '50%',
      transform: 'translateX(-50%)',
      maxWidth: '1280px',
      width: '82%',
      padding: '10px 24px',
      background: 'rgba(5, 8, 16, 0.92)',
      border: '1.5px solid rgba(20, 241, 149, 0.58)',
      boxShadow: '0 8px 28px rgba(0, 0, 0, 0.78)',
      borderRadius: '12px',
      color: '#F8FAFC',
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: '20px',
      fontWeight: '600',
      lineHeight: '1.38',
      textAlign: 'center',
      zIndex: '999999',
      backdropFilter: 'blur(10px)',
    });
    document.body.appendChild(bar);
  }
  bar.textContent = captionText;
}
"""


async def synthesize_per_caption_wavs(
    scenes: list[dict], proxy: str | None, ffmpeg_exe: str, fps: int
) -> Path:
    import edge_tts

    voice = "en-US-GuyNeural"
    wav_list: list[Path] = []
    clip_counter = 0

    for sc in scenes:
        for cap_obj in sc["captions"]:
            raw_mp3 = TEMP_DIR / f"clip_{clip_counter:02d}.mp3"
            norm_wav = TEMP_DIR / f"clip_{clip_counter:02d}.wav"
            spoken = cap_obj["spoken"]

            last_err: Exception | None = None
            for candidate_proxy in (None, proxy):
                try:
                    comm = edge_tts.Communicate(
                        spoken, voice, rate="+10%", proxy=candidate_proxy
                    )
                    await comm.save(str(raw_mp3))
                    last_err = None
                    break
                except Exception as err:
                    last_err = err

            if last_err is not None:
                escaped = spoken.replace("'", "''")
                ps_script = (
                    "Add-Type -AssemblyName System.Speech; "
                    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
                    "$s.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::Male, "
                    "[System.Speech.Synthesis.VoiceAge]::Adult, 0, [Globalization.CultureInfo]'en-US'); "
                    f"$s.SetOutputToWaveFile('{norm_wav.as_posix()}'); "
                    f"$s.Speak('{escaped}'); $s.Dispose();"
                )
                subprocess.run(["powershell", "-NoProfile", "-Command", ps_script], check=True)
                raw_dur = get_media_duration(ffmpeg_exe, norm_wav)
            else:
                raw_dur = get_media_duration(ffmpeg_exe, raw_mp3)

            # Snap clip duration to an exact integer number of video frames (+0.2s breathing pause)
            frames_count = max(6, int(math.ceil((raw_dur + 0.20) * fps)))
            exact_dur = frames_count / fps

            # Convert to 44.1kHz stereo PCM WAV padded with silence to exact_dur so frame count == audio duration to 0.00ms!
            src_audio = norm_wav if last_err is not None else raw_mp3
            final_wav = TEMP_DIR / f"pcm_{clip_counter:02d}.wav"
            subprocess.run(
                [
                    ffmpeg_exe,
                    "-y",
                    "-i",
                    str(src_audio),
                    "-af",
                    f"apad=whole_dur={exact_dur:.4f}",
                    "-t",
                    f"{exact_dur:.4f}",
                    "-ar",
                    "44100",
                    "-ac",
                    "2",
                    "-c:a",
                    "pcm_s16le",
                    str(final_wav),
                ],
                check=True,
                capture_output=True,
            )

            cap_obj["frames_count"] = frames_count
            cap_obj["exact_dur"] = exact_dur
            wav_list.append(final_wav)
            clip_counter += 1

    # Concatenate all exact PCM WAVs into ONE seamless master WAV
    wav_concat = TEMP_DIR / "wav_concat.txt"
    wav_concat.write_text(
        "\n".join(f"file '{w.as_posix()}'" for w in wav_list),
        encoding="utf-8",
    )
    master_wav = TEMP_DIR / "master_audio.wav"
    subprocess.run(
        [
            ffmpeg_exe,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(wav_concat),
            "-c",
            "copy",
            str(master_wav),
        ],
        check=True,
        capture_output=True,
    )
    return master_wav


async def wait_for_mint_ready(page, expected_mint: str) -> None:
    await page.wait_for_function(
        """(targetMint) => {
          const el = document.querySelector('.app-shell');
          if (!el) return false;
          return el.getAttribute('data-loaded-mint') === targetMint &&
                 el.getAttribute('data-loading') === 'false';
        }""",
        arg=expected_mint,
        timeout=35000,
    )
    await page.wait_for_timeout(200)


async def capture_all_frames(scenes: list[dict], base_url: str, frames_dir: Path, fps: int) -> None:
    from playwright.async_api import async_playwright

    srt_entries: list[str] = []
    global_frame_idx = 0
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
        await wait_for_mint_ready(page, JUP_MINT)

        for sc_idx, sc in enumerate(scenes):
            setup_fn = sc.get("setup")
            if setup_fn:
                await setup_fn(page)

            for cap_idx, cap_obj in enumerate(sc["captions"]):
                cap_action = cap_obj.get("on_start")
                if cap_action:
                    await cap_action(page)

                display_text = cap_obj["display"]
                frames_count = cap_obj["frames_count"]
                exact_dur = cap_obj["exact_dur"]

                srt_entries.append(
                    f"{srt_idx}\n{fmt_srt_time(global_t)} --> {fmt_srt_time(global_t + exact_dur)}\n{display_text}\n"
                )
                srt_idx += 1
                global_t += exact_dur

                scroll_target = cap_obj.get("smooth_scroll_to")
                start_scroll = await page.evaluate("window.scrollY") if scroll_target is not None else 0
                code_scroll_bottom = cap_obj.get("smooth_code_scroll_bottom", False)
                code_scroll_max = (
                    await page.evaluate(
                        "() => { const el = document.getElementById('live-audit-code-pre'); return el ? (el.scrollHeight - el.clientHeight) : 0; }"
                    )
                    if code_scroll_bottom
                    else 0
                )

                await page.evaluate(CAPTION_INJECT_JS, display_text)

                for local_f in range(frames_count):
                    if scroll_target is not None and local_f <= 10:
                        t_norm = local_f / 10.0
                        eased = 0.5 - 0.5 * math.cos(math.pi * t_norm)
                        cur_y = int(round(start_scroll + (scroll_target - start_scroll) * eased))
                        await page.evaluate(f"window.scrollTo(0, {cur_y})")

                    if code_scroll_bottom and code_scroll_max > 0 and local_f <= 12:
                        t_norm = local_f / 12.0
                        eased = 0.5 - 0.5 * math.cos(math.pi * t_norm)
                        cur_cy = int(round(code_scroll_max * eased))
                        await page.evaluate(
                            f"() => {{ const el = document.getElementById('live-audit-code-pre'); if (el) el.scrollTop = {cur_cy}; }}"
                        )

                    frame_file = frames_dir / f"f_{global_frame_idx:05d}.jpg"
                    await page.screenshot(path=str(frame_file), type="jpeg", quality=92)
                    global_frame_idx += 1

            print(
                f"[Video] Captured Scene {sc_idx + 1}/{len(scenes)} (total frames so far: {global_frame_idx})"
            )

        await browser.close()

    OUTPUT_SRT.write_text("\n".join(srt_entries), encoding="utf-8")


def wait_for_http(url: str, timeout_s: float = 20.0) -> bool:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with opener.open(url, timeout=2) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.35)
    return False


async def main() -> None:
    import imageio_ffmpeg

    fps = 12
    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    proxy = detect_proxy()
    print(f"[Video] FFmpeg: {ffmpeg_exe} | Proxy: {proxy or 'Direct'} | FPS: {fps}")

    if TEMP_DIR.exists():
        shutil.rmtree(TEMP_DIR)
    frames_dir = TEMP_DIR / "all_frames"
    frames_dir.mkdir(parents=True, exist_ok=True)

    npm_exe = shutil.which("npm.cmd") or shutil.which("npm") or "npm.cmd"
    print("[Video] Building production frontend bundle...")
    subprocess.run([npm_exe, "run", "build"], cwd=str(ROOT_DIR), check=True)

    port = "4188"
    env = os.environ.copy()
    env["PORT"] = port
    env["SOLSCOPE_CACHE_TTL_MS"] = "180000"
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
            raise RuntimeError(f"Local SolScope server failed to start on port {port}")

        # Pre-warm JUP cache & read exact live score + liquidity so caption numbers match the screen 100%!
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(f"{base_url}/api/research/{JUP_MINT}", timeout=20) as jup_resp:
            jup_live = json.loads(jup_resp.read().decode("utf-8"))
        jup_score = int(jup_live["risk"]["overallScore"])
        jup_liq_m = float(jup_live["overview"]["liquidityUsd"]) / 1_000_000.0
        jup_liq_disp = f"${jup_liq_m:.2f}M" if jup_liq_m >= 1.0 else f"${jup_live['overview']['liquidityUsd'] / 1000.0:.0f}K"

        async def setup_scene1_jup(page):
            await page.evaluate("window.scrollTo(0, 0)")
            await page.click("button.nav-tab:has-text('Terminal')")
            await page.click("button.preset-chip:has-text('JUP')")
            await wait_for_mint_ready(page, JUP_MINT)

        async def cap1b_copilot(page):
            await page.click("button.prompt-chip:has-text('Check DEX liquidity depth')")
            await page.wait_for_timeout(250)

        async def setup_scene2_bonk(page):
            await page.evaluate("window.scrollTo(0, 0)")
            await page.click("button.preset-chip:has-text('BONK')")
            await wait_for_mint_ready(page, BONK_MINT)

        async def setup_scene3_rugsim(page):
            await page.evaluate("window.scrollTo(0, 0)")
            await page.click("button.preset-chip:has-text('RUGSIM')")
            await wait_for_mint_ready(page, RUG_MINT)

        async def setup_scene4_mcp_trace(page):
            await page.evaluate("window.scrollTo(0, 0)")
            # Trigger symbol search "JUP" so Tool #1 (`get-defi-v3-search`) + all 5 answer tools (6 Playbook tools total!) appear in MCP Trace!
            await page.click("button.nav-tab:has-text('Terminal')")
            await page.fill("input.mint-input", "JUP")
            await page.click("button.scan-btn")
            await wait_for_mint_ready(page, JUP_MINT)
            await page.click("button.nav-tab:has-text('MCP Trace')")
            await page.wait_for_timeout(250)

        async def setup_scene5_selftest_code(page):
            await page.evaluate("window.scrollTo(0, 0)")
            await page.click("button.nav-tab:has-text('MCP Self-Test')")
            await page.wait_for_function(
                "() => document.querySelector('.app-shell')?.getAttribute('data-selftest-ready') === 'true'",
                timeout=15000,
            )
            await page.wait_for_timeout(200)

        async def setup_scene6_learnings(page):
            await page.evaluate("window.scrollTo(0, 0)")
            await page.click("button.nav-tab:has-text('Learnings')")
            await page.wait_for_timeout(200)

        scenes = [
            {
                "setup": setup_scene1_jup,
                "captions": [
                    {
                        "display": "Hi Solana builders! After joining Tran Ba Dat's Birdeye MCP Live Build, I built SolScope MCP for Superteam Vietnam's Winter Challenge.",
                        "spoken": "Hi Solana builders! After joining Tran Ba Dat's Birdeye M C P Live Build, I built SolScope M C P for Superteam Vietnam's Winter Challenge.",
                    },
                    {
                        "display": f"It runs Dat's 6-tool Token Research Playbook — scoring Jupiter {jup_score}/100 with revoked SPL authorities and {jup_liq_disp} DEX liquidity.",
                        "spoken": f"It runs Dat's six-tool Token Research Playbook, scoring Jupiter {jup_score} out of one hundred, with revoked S P L authorities and {jup_liq_m:.2f} million dollars in decentralized exchange liquidity.",
                        "on_start": cap1b_copilot,
                    },
                ],
            },
            {
                "setup": setup_scene2_bonk,
                "captions": [
                    {
                        "display": "On Slide 11, Dat noted a key blocker: Birdeye's free plan cannot call get-defi-token_security or get-holder-v1-distribution (Lite+ only).",
                        "spoken": "On Slide eleven, Dat noted a key blocker: Birdeye's free plan cannot call token security or holder distribution, which require a paid Lite Plus plan.",
                    },
                    {
                        "display": "Meanwhile BONK's 88-trillion raw supply overflows MAX_SAFE_INTEGER by 1,000x, and public RPCs throttle unindexed holder scans with HTTP 403/429.",
                        "spoken": "Meanwhile BONK's eighty-eight trillion raw supply overflows JavaScript's max safe integer by one thousand times, and public R P C nodes throttle unindexed holder scans.",
                    },
                ],
            },
            {
                "setup": setup_scene3_rugsim,
                "captions": [
                    {
                        "display": "SolScope unlocks Lite+ safety checks free via Solana RPC — plunging this Token-2022 honeypot to 10/100 HIGH RUG DANGER.",
                        "spoken": "SolScope unlocks Lite Plus safety checks free via Solana R P C, plunging this Token twenty-twenty-two honeypot to ten out of one hundred, high rug danger.",
                    },
                    {
                        "display": "It catches active Mint & Freeze keys, Token-2022 Permanent Delegate seizure hooks, a 25% transfer tax, and 96% buy-only honeypot flow.",
                        "spoken": "It catches active Mint and Freeze keys, Token twenty-twenty-two Permanent Delegate seizure hooks, a twenty-five percent transfer tax, and ninety-six percent buy-only honeypot flow.",
                        "smooth_scroll_to": 150,
                    },
                ],
            },
            {
                "setup": setup_scene4_mcp_trace,
                "captions": [
                    {
                        "display": "Scoping ~100 Birdeye MCP tools down to Dat's 6-tool playbook: get-defi-v3-search finds the mint, and 5 tools answer with a 60s cache.",
                        "spoken": "Scoping nearly one hundred Birdeye M C P tools down to Dat's six-tool playbook: v three search finds the mint, and five tools answer with a sixty-second burst cache.",
                    },
                    {
                        "display": "Drop our root .mcp.json with mcp-remote x-api-key header auth into Claude Code or Cursor to stop irrelevant calls & runaway API costs.",
                        "spoken": "Drop our root dot M C P dot JSON file with M C P remote header authentication into Claude Code or Cursor to prevent irrelevant calls and runaway A P I costs.",
                    },
                ],
            },
            {
                "setup": setup_scene5_selftest_code,
                "captions": [
                    {
                        "display": "Here is our live 7-tool MCP JSON-RPC self-test passing alongside the exact TypeScript BigInt & Token-2022 extension audit source.",
                        "spoken": "Here is our real-time seven-tool M C P JSON R P C self-test passing alongside the exact TypeScript BigInt and Token twenty-twenty-two extension audit source.",
                    },
                    {
                        "display": "If Solana RPC times out, SolScope never defaults authorities to null — it fails closed and caps unverified tokens at 55/100.",
                        "spoken": "If a Solana R P C node times out, SolScope never defaults authorities to null. It fails closed and caps unverified tokens at fifty-five out of one hundred.",
                        "smooth_code_scroll_bottom": True,
                    },
                ],
            },
            {
                "setup": setup_scene6_learnings,
                "captions": [
                    {
                        "display": "Takeaway from Dat's session: scope agents to 6 focused MCP tools, unlock Lite+ security via RPC fallback, and pre-score deterministically.",
                        "spoken": "Key takeaway from Dat's session: scope agents to six focused M C P tools, unlock Lite Plus security via R P C fallback, and pre-score risk deterministically.",
                    },
                    {
                        "display": "SolScope MCP is open-source at github.com/xh1994/solscope-mcp — thanks to Tran Ba Dat, Birdeye, and Superteam Vietnam!",
                        "spoken": "SolScope M C P is open-source on GitHub at X H nineteen ninety-four. Huge thanks to Tran Ba Dat, Birdeye, and Superteam Vietnam!",
                    },
                ],
            },
        ]

        print("[Video] Synthesizing per-caption neural voiceover & exact master WAV...")
        master_wav = await synthesize_per_caption_wavs(scenes, proxy, ffmpeg_exe, fps)

        print("[Video] Capturing 12-FPS 1920x1080 deterministic walkthrough...")
        await capture_all_frames(scenes, base_url, frames_dir, fps)

        print("[Video] Encoding single-pass H.264 + AAC MP4 (zero drift)...")
        subprocess.run(
            [
                ffmpeg_exe,
                "-y",
                "-framerate",
                str(fps),
                "-i",
                str(frames_dir / "f_%05d.jpg"),
                "-i",
                str(master_wav),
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
                "-movflags",
                "+faststart",
                "-shortest",
                str(OUTPUT_MP4),
            ],
            check=True,
            capture_output=True,
        )

        final_dur = get_media_duration(ffmpeg_exe, OUTPUT_MP4)
        if final_dur >= 119.0:
            raise RuntimeError(
                f"Video duration {final_dur:.2f}s exceeded 119.0s safety ceiling (must stay strictly < 120s)!"
            )
        size_mb = OUTPUT_MP4.stat().st_size / (1024 * 1024)
        print(
            f"\n✅ V2 VIDEO READY: {OUTPUT_MP4} | Duration: {final_dur:.2f}s (<120s limit!) | Size: {size_mb:.2f} MB"
        )
    finally:
        server_proc.terminate()
        try:
            server_proc.wait(timeout=5)
        except Exception:
            server_proc.kill()


if __name__ == "__main__":
    asyncio.run(main())
