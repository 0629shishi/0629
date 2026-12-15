import type { SpecialDate } from "./special-dates";
// Trigger only for an explicit invitation to create a date and an affirmative reply.
// Never infer the first date from a message timestamp.
export function anniversaryIntent(text: string) {
  const t = text.replace(/\s/g, "").replaceAll("要不要", "要");
  return (
    /纪念日/.test(t) &&
    /(?:建|见个|创建|设|添加|加个|加一|存|记录|记下|记成|记为|定为|当作|作为|加到|写进|放进|列为|做个|补个|标记|约定|定个|定一|算作)/.test(
      t,
    ) &&
    !/不要|不想|别|取消|不建|没必要|不用|还没|没有|不打算|暂时不|不可以|不准|禁止|没想|是否已经|删除|不加|不设|不记|不需要|不做|不当|不定|不存|不是|不打算|算了|已建|建过|建好|怎么建|如何建|如果|假如/.test(
      t,
    )
  );
}
export function chatDateDraft(user: string, answer: string, today: string): SpecialDate | undefined {
  if (
    !anniversaryIntent(user) ||
    !/好[啊的呀哇哦，。！,!～~啦]|^好$|当然|一定|肯定|记下|记好|记住|记在|已经.*[建加存设]|没问题|可以[啊的呀，。！!]|^可以$|^行[呀啊，。！!]?|已建|建好|就这么定|每年|答应/.test(
      answer,
    ) ||
    /不能|不行|不想|不记得|忘了|不清楚|不确定|不同意|不知道|不愿|不建|不设|不加|不要|算了|拒绝|不可以|不合适|不应该|还没|没有|先别|没法|不方便|不太|暂时不|先不/.test(
      answer,
    )
  )
    return;
  const text = (user + " " + answer).replace(/(\d)\s*([年月.\/-])\s*/g, "$1$2");
  const dates = [
    ...new Set(
      [...text.matchAll(/(?:^|\D)(\d{4})[年.\/-](\d{1,2})[月.\/-](\d{1,2})(?!\d)/g)]
        .map((m) => m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0"))
        .filter((d) => {
          const value = new Date(d + "T12:00:00Z");
          return Number.isFinite(+value) && value.toISOString().slice(0, 10) === d;
        }),
    ),
  ];
  const date =
    dates.length === 1
      ? dates[0]
      : !dates.length && /今天(?:是|就|作为|定为|设为|当作)|把今天|从今天/.test(user)
        ? today
        : "";
  const explicit = user.match(/[「“《](.{1,35}?)[」”》]/)?.[1];
  const title =
    explicit ||
    (/确定关系|在一起|恋爱|交往/.test(text)
      ? "恋爱纪念日"
      : /约会/.test(text)
        ? /第一次|首次|初次/.test(text)
          ? "首次约会纪念日"
          : "约会纪念日"
        : /初遇|见面|认识|相遇/.test(text)
          ? "初遇纪念日"
          : /旅行/.test(text)
            ? "旅行纪念日"
            : "");
  return { date, title, kind: "纪念日" };
}
