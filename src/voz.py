"""Gera a fala do rádio com o Piper, sem internet. Quem inicia e conversa com este processo é src/voz.js.

Entrada: uma linha JSON por frase, {"voz": caminho do .onnx, "texto": ...}.
Saída: 4 bytes com o tamanho e o WAV. Tamanho zero = falhou.
"""
import array
import io
import json
import os
import struct
import sys
import wave

saida = os.fdopen(os.dup(1), "wb")
os.dup2(2, 1)  # nenhuma biblioteca pode escrever no meio do áudio

import onnxruntime  # noqa: E402

_opcoes = onnxruntime.SessionOptions


def opcoes():
    # Dois núcleos bastam para a voz e deixam o resto para o jogo; sem a reserva antecipada, usa menos memória.
    o = _opcoes()
    o.intra_op_num_threads = 2
    o.inter_op_num_threads = 1
    o.enable_cpu_mem_arena = False
    return o


onnxruntime.SessionOptions = opcoes
from piper_tts import PiperVoice  # noqa: E402

SILENCIO = 400  # amplitude (de 32767) abaixo da qual não há fala

vozes = {}


def aparar(pcm, taxa):
    """Tira o silêncio que o modelo põe no começo (~0,27 s) e deixa uma pausa curta no fim."""
    a = array.array("h", pcm)
    ini = next((i for i, x in enumerate(a) if abs(x) > SILENCIO), 0)
    fim = next((i for i in range(len(a) - 1, -1, -1) if abs(a[i]) > SILENCIO), len(a) - 1)
    return a[max(0, ini - taxa // 50):fim + taxa // 6].tobytes()


def gerar(caminho, texto):
    if caminho not in vozes:
        vozes[caminho] = PiperVoice.load(caminho)
    memoria = io.BytesIO()
    with wave.open(memoria, "wb") as w:
        vozes[caminho].synthesize_wav(texto, w)
    memoria.seek(0)
    with wave.open(memoria) as r:
        parametros, pcm = r.getparams(), r.readframes(r.getnframes())
    saida_wav = io.BytesIO()
    with wave.open(saida_wav, "wb") as w:
        w.setparams(parametros)
        w.writeframes(aparar(pcm, parametros.framerate))
    return saida_wav.getvalue()


for linha in sys.stdin.buffer:
    try:
        pedido = json.loads(linha)
        audio = gerar(pedido["voz"], pedido["texto"])
    except Exception as e:
        print(f"Voz: {e!r}", file=sys.stderr, flush=True)
        audio = b""
    saida.write(struct.pack("<I", len(audio)) + audio)
    saida.flush()
