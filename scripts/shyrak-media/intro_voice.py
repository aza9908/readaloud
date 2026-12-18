"""Compose the six ElevenLabs takes per language. Supply the timestamped raw
recordings directory, optionally followed by directories with corrected takes.
Run from the project root. A continuous 44.1 kHz track is the intro clock."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import numpy as np

FF = os.getenv("FFMPEG", "ffmpeg")
RATE = 44100
DURATION = [7.2, 7.5, 7.4, 9.2, 8.5, 5.8]
OUT = Path("public/shyrak")
takes = {}
for folder in map(Path, sys.argv[1:]):
    for name, timing in json.loads((folder/"timings.json").read_text()).items():
        takes[name] = (folder/(name+".mp3"), timing)


def samples(path, tempo):
    x = subprocess.check_output([FF, "-v", "error", "-i", str(path), "-af", f"atempo={tempo}",
                                 "-f", "f32le", "-ac", "1", "-ar", str(RATE), "-"])
    return np.frombuffer(x, np.float32).copy()


def mix(lang):
    starts = []
    bed = np.zeros(round(sum(DURATION) * RATE), np.float32)
    for index, length in enumerate(DURATION):
        name = f"{lang}-{index+1}"
        path, timing = takes[name]
        chars = "".join(timing["characters"])
        # The directions to V3 are silent, and Book-ser is one word.
        tokens = list(re.finditer(r"\S+", re.sub(r"\[[^\]]+\]", lambda x:" "*len(x[0]), chars)))
        times = [timing["character_start_times_seconds"][m.start()] for m in tokens]
        # Preserve pitch. Give the quicker Russian performance a little room to breathe.
        tempo = {"ru":[.9,.91,.90,.94,.97,.99], "kk":[1,.97,.97,.95,1,.94],
                 "en":[1,.97,1,1,.97,.95]}[lang][index]
        x = samples(path, tempo)
        # Retain soft word endings, remove only long padding after the final word.
        audible = np.flatnonzero(np.abs(x) > .004)
        end = min(len(x), audible[-1] + int(.18*RATE))
        x = x[:end]
        extra = length - len(x)/RATE
        assert extra >= .04, (name,extra)
        # Spread the available room over existing punctuation pauses. Never cut speech.
        if lang == "ru" and extra > .7:
            boundaries = [i for i,m in enumerate(tokens[:-1]) if m[0].endswith((".",":",",","!"))]
            reserve = min(.49, (extra-.66) / max(1,len(boundaries)))
            for i in reversed(boundaries):
                pos = int(times[i+1]*RATE/tempo)
                left = max(0, pos-int(.23*RATE))
                area = x[left:pos+int(.02*RATE)]
                energies = np.convolve(area**2,np.ones(530),mode="valid")
                if energies.min()/530 > .00002:
                    continue
                split = left + int(energies.argmin()) + 265
                pad = int(reserve*RATE)
                x = np.concatenate((x[:split],np.zeros(pad,np.float32),x[split:]))
                times[i+1:] = [t + pad*tempo/RATE for t in times[i+1:]]
        # Uniform perceived level. Short fades at file edges, no gate on consonants.
        blocks = x[:len(x)//882*882].reshape(-1,882)
        power = np.mean(blocks**2,axis=1)
        rms = np.sqrt(power[power>power.mean()*.08].mean())
        x *= min(.105/rms,.94/np.max(abs(x)))
        fade = int(.009*RATE)
        x[:fade] *= np.linspace(0,1,fade)
        x[-fade:] *= np.linspace(1,0,fade)
        offset = sum(DURATION[:index])
        lead = (length-len(x)/RATE) * (.32 if index==5 else .45)
        start = round((offset+lead)*RATE)
        # Exclude the breath after the first sentence pair, not the final consonant.
        end_voice = {"ru-1":4.64,"kk-1":6.57}.get(name)
        if end_voice:
            stop = len(x) - round((timing["character_end_times_seconds"][-1]-end_voice)/tempo*RATE)
            x[stop:] = 0
            x[stop-1323:stop] *= np.linspace(1,0,1323)
        bed[start:start+len(x)] = x
        times[0] = min(times[0],audible[0]*tempo/RATE)
        cues = [round(1000*(offset+lead+t/tempo)) for t in times]
        assert cues[-1] < round(1000*(offset+length))
        starts.append(cues)
        print(name, len(tokens), "lead/last (s)", round(lead,3),round(lead+len(x)/RATE,3))
    bed *= min(10**(2.8/20), .92/np.max(abs(bed)))
    subprocess.run([FF,"-v","error","-y","-f","f32le","-ar",str(RATE),"-ac","1","-i","-",
                    "-c:a","aac","-b:a","128k","-movflags","+faststart",
                    str(OUT / f"intro-story-{lang}.m4a")], input=bed.tobytes(),check=True)
    return starts


if __name__ == "__main__":
    words = {lang: mix(lang) for lang in ("ru","kk","en")}
    timeline = {"boundaries":np.rint(np.cumsum([0]+DURATION)*1000).astype(int).tolist(),"words":words}
    Path("src/shyrak/introTiming.json").write_text(json.dumps(timeline,separators=(",",":"))+"\n")
