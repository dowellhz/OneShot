"""Compare expected dialogue with a time-coded transcription."""

from difflib import SequenceMatcher
import re
import unicodedata

from opencc import OpenCC


TRADITIONAL_TO_SIMPLIFIED = OpenCC("t2s")
HAN = re.compile(r"[\u3400-\u9fff\uf900-\ufaff]")
KANA_OR_HANGUL = re.compile(r"[\u3040-\u30ff\uac00-\ud7af]")
TOKEN = re.compile(r"[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]|[^\W_]+",re.UNICODE)


def speech_tokens(text, *, normalize_han=False):
    normalized = unicodedata.normalize("NFKC",text).casefold()
    if normalize_han and HAN.search(normalized):
        normalized = TRADITIONAL_TO_SIMPLIFIED.convert(normalized)
    # Keep unspaced scripts at character granularity and other scripts at word granularity.
    separated = re.sub(r"([\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af])",r" \1 ",normalized)
    return TOKEN.findall(separated)


def dialogue_differences(expected, result):
    actual, cue_numbers = [], []
    expected_text = " ".join(expected)
    normalize_han = bool(HAN.search(expected_text) and not KANA_OR_HANGUL.search(expected_text))
    cues = result["captions"]
    for index, cue in enumerate(cues or [{"text":result["text"]}]):
        tokens = speech_tokens(cue["text"],normalize_han=normalize_han)
        actual.extend(tokens)
        cue_numbers.extend([index] * len(tokens))
    wanted = speech_tokens(expected_text,normalize_han=normalize_han)
    if len(actual) > 6000 or len(wanted) > 6000:
        raise ValueError("对白过长，请缩短核对区间")
    differences = []
    for operation,a,b,c,d in SequenceMatcher(None,wanted,actual,autojunk=False).get_opcodes():
        if operation == "equal":
            continue
        item = {"type":{"insert":"unexpected","delete":"missing","replace":"different"}[operation],
                "expected":" ".join(wanted[a:b]),"actual":" ".join(actual[c:d])}
        if cues and c < d:
            item.update(start=cues[cue_numbers[c]]["start"],end=cues[cue_numbers[d-1]]["end"])
        differences.append(item)
    return {"matches":not differences,"differences":differences[:30],"difference_count":len(differences)}
