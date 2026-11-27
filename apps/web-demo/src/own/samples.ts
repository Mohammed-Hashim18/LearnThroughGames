import type { NotesLanguage } from './prompts.ts';

/** Short sample notes for "Try with sample notes": a process, terms and a number to ask about. */
export const SAMPLE_NOTES: Record<NotesLanguage, string> = {
  en: `The water cycle
The Sun heats the water in seas, rivers and lakes, and it turns into water vapour. This is called evaporation.
As the vapour rises, it cools and turns into tiny droplets that gather into clouds. This is called condensation.
When the droplets become heavy, they fall as rain, snow or hail. This is called precipitation.
The water flows in rivers back to the sea, or soaks into the ground and becomes groundwater. This is called collection.
Plants also give off water vapour from their leaves. This is called transpiration.
About 97% of the water on Earth is salty water in the seas and oceans.`,
  ar: `دورة الماء في الطبيعة
تُسخّن الشمس ماء البحار والأنهار والبحيرات فيتحوّل إلى بخار ماء، وتُسمّى هذه العملية التبخّر.
يرتفع البخار إلى أعلى فيبرد ويتحوّل إلى قطرات صغيرة تتجمّع في الغيوم، وتُسمّى هذه العملية التكاثف.
عندما تثقل القطرات تسقط على شكل مطر أو ثلج أو بَرَد، وتُسمّى هذه العملية الهطول.
يجري الماء في الأنهار عائداً إلى البحر، أو يتسرّب إلى باطن الأرض فيصبح مياهاً جوفية، وتُسمّى هذه المرحلة التجمّع.
تُخرج النباتات بخار الماء من أوراقها، وتُسمّى هذه العملية النتح.
نحو ٩٧٪ من ماء الأرض ماء مالح في البحار والمحيطات.`,
};
