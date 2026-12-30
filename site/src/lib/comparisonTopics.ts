import { getCityTopics } from "./cityTopics";
import { getMunicipalities } from "./municipalities";
import { topicTerms } from "./topicTerms.mjs";

const entries = getMunicipalities()
  .map(({slug, council_name, furigana}) => ({slug, council_name, furigana, topics:getCityTopics(slug)}))
  .filter(c => c.topics.length)
  .sort((a,b) => a.furigana.localeCompare(b.furigana, "ja"));

export const comparisonTopics = topicTerms.map(t => ({
  ...t, councils: entries.flatMap(c => {
    const topic = c.topics.find(x => x.key === t.key);
    return topic ? [{slug:c.slug, name:c.council_name, count:topic.count, meetings:topic.meetings}] : [];
  }),
})).filter(t => t.councils.length >= 2);
