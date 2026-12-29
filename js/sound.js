/* sound.js — 程序化合成音效与音频偏好（静音 / 音量）；不依赖画布，可在无头测试环境加载 */
(function (global) {
  'use strict';

  /* 全部为程序化合成的原创短音，不使用任何原作音乐或外部音频文件 */
  const Sound = {
    ac: null,
    muted: false,
    volume: 0.8,
    // 从全局设置键读取偏好；无 SAVE 环境（异常加载）时回落默认值
    loadSettings: function () {
      const s = global.SAVE ? global.SAVE.getSettings() : { muted: false, volume: 0.8 };
      this.muted = !!s.muted;
      let v = Number(s.volume);
      if (!(v >= 0)) v = 0.8;
      this.volume = Math.max(0, Math.min(1, v));
    },
    persist: function () {
      if (global.SAVE) global.SAVE.saveSettings({ muted: this.muted, volume: this.volume });
    },
    ensure: function () {
      // 浏览器自动播放限制：AudioContext 仅在用户首次输入（按键 / 点击）回调内创建或恢复
      if (!this.ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ac = new AC();
      }
      if (this.ac && this.ac.state === 'suspended') this.ac.resume();
    },
    setMuted: function (m) { this.muted = !!m; this.persist(); },
    toggleMuted: function () { this.setMuted(!this.muted); return this.muted; },
    setVolume: function (v) {
      let n = Number(v);
      if (!(n >= 0)) n = this.volume;
      this.volume = Math.max(0, Math.min(1, n));
      this.persist();
    },
    tone: function (freq, dur, type, vol) {
      if (this.muted || !this.ac) return;
      const amp = (vol || 0.12) * this.volume;
      const o = this.ac.createOscillator(), g = this.ac.createGain();
      o.type = type || 'square'; o.frequency.value = freq;
      g.gain.setValueAtTime(amp, this.ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ac.currentTime + dur);
      o.connect(g); g.connect(this.ac.destination);
      o.start(); o.stop(this.ac.currentTime + dur);
    },
    /* ----- 战斗音效（既有，保留不变） ----- */
    hit: function () { this.tone(170, 0.09, 'square', 0.12); },
    heal: function () { this.tone(520, 0.12, 'triangle', 0.12); this.tone(660, 0.14, 'triangle', 0.1); },
    victory: function () { [440, 554, 659, 880].forEach(function (f, i) { setTimeout(function () { Sound.tone(f, 0.14, 'square', 0.1); }, i * 110); }); },
    flee: function () { this.tone(300, 0.12, 'sawtooth', 0.08); this.tone(220, 0.14, 'sawtooth', 0.08); },
    battleStart: function () { this.tone(220, 0.1, 'square', 0.1); setTimeout(function () { Sound.tone(330, 0.12, 'square', 0.1); }, 100); },
    // 战车相关：主炮低鸣炮击、装甲金属格挡、乘骑切换
    cannon: function () { this.tone(95, 0.16, 'sawtooth', 0.14); this.tone(150, 0.08, 'square', 0.08); },
    armor: function () { this.tone(320, 0.06, 'square', 0.1); this.tone(240, 0.05, 'square', 0.07); },
    mount: function () { this.tone(260, 0.08, 'triangle', 0.1); this.tone(340, 0.1, 'triangle', 0.09); },
    /* ----- 菜单 / 界面反馈音 ----- */
    cursor: function () { this.tone(620, 0.04, 'square', 0.06); },
    confirm: function () { this.tone(520, 0.07, 'square', 0.09); this.tone(680, 0.09, 'square', 0.08); },
    cancel: function () { this.tone(320, 0.08, 'square', 0.09); this.tone(240, 0.1, 'square', 0.08); },
    buy: function () { this.tone(700, 0.06, 'triangle', 0.1); this.tone(940, 0.09, 'triangle', 0.09); },
    sell: function () { this.tone(500, 0.06, 'triangle', 0.09); this.tone(380, 0.09, 'triangle', 0.08); },
    equip: function () { this.tone(440, 0.08, 'triangle', 0.1); this.tone(560, 0.09, 'triangle', 0.09); },
    unequip: function () { this.tone(380, 0.08, 'triangle', 0.09); this.tone(300, 0.09, 'triangle', 0.08); },
    save: function () {
      this.tone(500, 0.07, 'square', 0.08);
      setTimeout(function () { Sound.tone(600, 0.07, 'square', 0.08); }, 80);
      setTimeout(function () { Sound.tone(720, 0.1, 'square', 0.08); }, 160);
    },
    error: function () { this.tone(150, 0.12, 'sawtooth', 0.1); this.tone(120, 0.12, 'sawtooth', 0.08); }
  };

  global.Sound = Sound;
  Sound.loadSettings();
})(window);
