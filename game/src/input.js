// input.js — keyboard and mouse: arrows/WASD drive, Space drifts, P pauses,
// R restarts, M mutes. Mouse clicks are handled by the menu buttons in game.js.

export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set();
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.key.toLowerCase());
      this.keys.add(e.key.toLowerCase());
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
    });
  }

  down(...names) {
    return names.some((n) => this.keys.has(n));
  }

  /** True once for the frame after the key went down. */
  wasPressed(...names) {
    return names.some((n) => this.pressed.has(n));
  }

  endFrame() {
    this.pressed.clear();
  }

  /** Drive input for the physics step: throttle, brake, steer, drift. */
  drive() {
    const throttle = this.down('arrowup', 'w') ? 1 : 0;
    const brake = this.down('arrowdown', 's') ? 1 : 0;
    const steer = (this.down('arrowleft', 'a') ? -1 : 0) + (this.down('arrowright', 'd') ? 1 : 0);
    const drift = this.down(' ');
    return { throttle, brake, steer, drift };
  }
}
