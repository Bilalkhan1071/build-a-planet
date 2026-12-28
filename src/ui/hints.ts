/** One line of text at a time, each shown when it is useful and then gone. */
export class Hints {
  private readonly el = document.getElementById('hint')!;
  private timer = 0;
  private next = 0;
  private pressed = false;
  private spun = false;

  say(text: string, seconds = 0): void {
    clearTimeout(this.timer);
    clearTimeout(this.next);
    this.el.textContent = text;
    this.el.classList.add('on');
    if (seconds) this.timer = window.setTimeout(() => { this.el.classList.remove('on'); }, seconds * 1000);
  }

  welcome(): void { if (!this.pressed) this.say('Go on, press your thumb in.'); }

  didPress(): void {
    if (this.pressed) return;
    this.pressed = true;
    if (this.spun) this.say('Lovely. Watch the green creep back.', 5);
    else this.say('Lovely. Now drag the wall to spin it.', 9);
  }

  didSpin(): void {
    if (this.spun) return;
    this.spun = true;
    if (this.pressed) this.el.classList.remove('on');
  }

  /** A discovery outranks the tips; the spin tip waits its turn. */
  island(): void {
    this.pressed = true;
    this.say('Oh! You made an island.', 4);
    if (!this.spun) this.next = window.setTimeout(() => { if (!this.spun) this.say('Drag the wall to spin it.', 6); }, 4000);
  }
}
