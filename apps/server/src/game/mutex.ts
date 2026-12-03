/**
 * Oda başına sıralı çalıştırma. Node tek iş parçacıklıdır ama `await` noktalarında işler araya girebilir;
 * bir odaya gelen tüm istekler (hamle, süre dolması, katılma, kopma) bu kuyruktan tek tek geçer.
 */
export class Mutex {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(fn: () => T | Promise<T>): Promise<T> {
    const result = this.tail.then(() => fn());
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }
}
