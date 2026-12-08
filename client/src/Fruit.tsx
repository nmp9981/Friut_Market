// 과일 이미지. 원본은 D:\MakeGame\FruitStore 의 과일 그림을 여백을 잘라 192px 로 맞춘 것이다.

const IMAGE: Record<string, string> = {
  감귤: 'tangerine',
  딸기: 'strawberry',
  바나나: 'banana',
  사과: 'apple',
  수박: 'watermelon',
  참외: 'korean-melon',
  키위: 'kiwi',
  포도: 'grape',
};

export function fruitImage(fruit: string): string | null {
  const file = IMAGE[fruit];
  return file ? `/fruits/${file}.png` : null;
}

/** 과일 그림. 그림이 없는 과일은 이름 첫 글자로 대신한다. */
export function FruitIcon({ fruit, size = 24 }: { fruit: string; size?: number }) {
  const src = fruitImage(fruit);
  if (!src) {
    return (
      <span className="fruit-icon fallback" style={{ width: size, height: size, fontSize: size * 0.5 }}>
        {fruit.slice(0, 1)}
      </span>
    );
  }
  return <img className="fruit-icon" src={src} alt="" width={size} height={size} draggable={false} />;
}

/** 그림과 이름을 함께 */
export function FruitLabel({ fruit, size = 22 }: { fruit: string; size?: number }) {
  return (
    <span className="fruit-label">
      <FruitIcon fruit={fruit} size={size} />
      {fruit}
    </span>
  );
}
