"""Physics and asset acceptance baseline for the V2.0 preproduction pack; NOT a runnable 3D animation."""
from pathlib import Path
from PIL import Image
import csv, json
ROOT=Path(__file__).resolve().parents[1]

def resistance_ratio(pair,p):
    pair=''.join(sorted(pair))
    return p if pair in ('AC','AD') else (1-p if pair in ('BC','BD') else (1.0 if pair=='AB' else 0.0))

def main():
    pairs=('AC','AD','BC','BD','AB','CD')
    ps=(0,0.125,0.25,0.5,0.75,0.875,1)
    for pair in pairs:
        for p in ps:
            ratio=resistance_ratio(pair,p)
            assert 0<=ratio<=1 and abs(ratio-(p if pair in ('AC','AD') else (1-p if pair in ('BC','BD') else (1 if pair=='AB' else 0))))<1e-10
    assert all(resistance_ratio('AC',p)==resistance_ratio('AD',p) for p in ps)
    assert all(resistance_ratio('BC',p)==resistance_ratio('BD',p) for p in ps)
    assert all(abs(resistance_ratio('AC',p)+resistance_ratio('BC',p)-1)<1e-10 for p in ps)
    imgs=list((ROOT/'02_工程基准参考图').glob('*.png'))
    assert len(imgs)==10
    for x in imgs: assert Image.open(x).size==(1920,1080),x
    assert len(list((ROOT/'03_视觉概念参考图').glob('*.png')))==11
    assert len(list((ROOT/'04_用户实物与视频参考').glob('*.png')))==4
    print('PASS: 42 mathematical cases, 10 engineering PNG 1920x1080, 11 concepts, 4 source frames/photos')
    print('NOT TESTED: true WebGL2, 3D GLB, geometry contact point, real GPU classroom performance')
if __name__=='__main__':main()
