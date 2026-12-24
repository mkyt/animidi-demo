# animidi demo

MIDIファイルを開くと、仮想の機械式楽器が演奏する3Dの舞台をブラウザの中で作って再生します。

https://mkyt.github.io/animidi-demo/

MIDIは外へ送りません。このリポジトリは自動で書き出したもので、更新のたびに置き換わります。

- 音源: [GeneralUser GS](https://github.com/mrbumpy409/GeneralUser-GS) (S. Christian Collins)。条件は `soundfont.LICENSE.txt`
- 描画: [three.js](https://threejs.org/)。条件は `three.LICENSE.txt`
- 計算と音の合成: [Pyodide](https://pyodide.org/)、[js-synthesizer](https://github.com/jet2jet/js-synthesizer)、[FluidSynth](https://www.fluidsynth.org/)。jsDelivrから読み込みます
