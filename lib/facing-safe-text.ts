// Only run on content fields, never on the request history or the structured reply envelope.
const internal =
  /^(?:(?:当时|当前)?在场(?:角色|人员|名单)|角色\s*ID|说话人|发言人|(?:当时的|当前的?)?场景|记忆指令|生图|绘图|中途加入记录|participant_?ids?|speaker(?:_?id)?|scene(?:_?id)?|reaction_id|calendar_memory|image_\w+|visual_\w+)/i;
export function cleanFacingText(value: string) {
  return value
    .replace(
      /<(calendar_memory|memory|image_description|image_prompt|think|analysis|scene_id|speaker_id)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
      "",
    )
    .replace(/【([^】\n]*)】/g, (all, body: string) => (internal.test(body.trim()) ? "" : all))
    .replace(
      /\[(?:当时在场角色ID|在场角色ID|speaker_id|scene_id|场景|生图|记忆指令)\s*[:：]\s*(?:\[[^\]]*\]|[^\]])*\]/gi,
      "",
    )
    .split(/\r?\n/)
    .map((line) => {
      const text = line.trim();
      // Discard ambiguous lines instead of trying to speak a damaged JSON object.
      if (
        /[{}]|```|<\/?[a-z_]+(?:\s|>)|【(?:当时|当前)?在场|(?:当时|当前)?在场角色\s*ID|当时的场景|(?:speaker_id|scene_id|participant_ids|calendar_memory)\b|["']?(?:segments|replies|dialogue|action|speaker(?:_?id)?|participant_?ids?|scene_?id|reaction_id|image_\w+|visual_\w+|calendar_memory|说话人(?:\s*ID)?|发言人(?:\s*ID)?|角色\s*ID|场景(?:ID)?|生图指令|记忆指令)["']?\s*[:：=]/i.test(
          text,
        )
      )
        return "";
      return text;
    })
    .filter(Boolean)
    .join("\n");
}
