# Speech recordings for browser tests

These three files each contain one spoken word, converted from the linked recording to mono, 16 kHz, signed 16-bit little-endian PCM. Each conversion is distributed under the license listed for its original.

| Fixture | Recording and author | License |
| --- | --- | --- |
| book.s16 | [En-us-book.ogg](https://commons.wikimedia.org/wiki/File:En-us-book.ogg) by Dvortygirl | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| kniga.s16 | [Ru-книга.ogg](https://commons.wikimedia.org/wiki/File:Ru-книга.ogg) by Сергей Сахно and Vion Nicolas, The Shtooka Project | [CC BY 3.0 US](https://creativecommons.org/licenses/by/3.0/us/) |
| kazakhstan.s16 | [Kk-kazakhstan.ogg](https://commons.wikimedia.org/wiki/File:Kk-kazakhstan.ogg) by Esetok | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |

The continuous-reading and free-retelling recordings below come from the test split of [Google FLEURS](https://huggingface.co/datasets/google/fleurs/tree/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). They are mono 16 kHz signed PCM with excess room tone trimmed. The reading and retelling clips are different complete human utterances in each language.

| Language | Reading source | Retelling source |
| --- | --- | --- |
| ru_ru | 10002861505982796062.wav | 10011799110630615565.wav |
| kk_kz | 16535373547775542902.wav | 13311668371505084803.wav |
| en_us | 10471564175308895403.wav | 1042003289011443756.wav |

The fluent-reading excerpts are from the same FLEURS test release and license. They use 10015465823387918619.wav (Russian), 10928023288567270231.wav (Kazakh) and 1003119935936341070.wav (English). The independent full-sentence recordings above also test that unrelated speech earns zero words.
The quiet Kazakh retelling 15127767364509310591.wav keeps the original level and room tone to exercise low-volume capture.

The Russian short-word regression uses two excerpts of FLEURS test utterance 10024935581249406669.wav under the same license. One includes “на заводе были обнаружены” and the other begins after the first “на”.

The four `kazakh-target-*` and `kazakh-wrong-ending` recordings use the [Piper Iseke voice](https://huggingface.co/rhasspy/piper-voices/tree/a2a2ad2739cb8a08e4fca97d6d08cd635d8333b7/kk/kk_KZ/iseke/x_low), trained on [ISSAI Kazakh TTS](https://github.com/IS2AI/Kazakh_TTS) (CC BY 4.0). They contain generated audio for “ағаларын іздеуге шығады” and “ағаларының іздеуге шығады”. FFmpeg's atempo filter preserves pitch in the variants at 0.72× and 1.38×.
