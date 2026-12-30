import type { CheckReport, ClaimResult, LinkCheck, ReportSource } from '../../shared/types';

export type ReportSectionKey = 'claims' | 'sources' | 'links' | 'research' | 'stages' | 'limits' | 'manual' | 'input';
export type MizanSectionKey = ReportSectionKey | 'summary';

export interface ReportSectionMeta {
  key: MizanSectionKey;
  label: string;
  elementId: string;
  buttonId?: string;
  context: string;
}

export interface ReportBrief {
  title: string;
  description: string;
  keyAlert: string;
  nextAction: string;
  statusGuide: string;
  primaryCta: string;
  topConcernClaim: ClaimResult | null;
  topContradictionClaim: ClaimResult | null;
  linkAttention: LinkCheck[];
  stats: {
    checked: number;
    supported: number;
    partial: number;
    contradicted: number;
    conflicting: number;
    contradictedTotal: number;
    unresolved: number;
    outdated: number;
    unresolvedTotal: number;
    notApplicable: number;
    totalClaims: number;
    relatedSources: number;
    evidenceSources: number;
    excludedSources: number;
    totalSources: number;
    linksCount: number;
    linksAttention: number;
    evidenceCount: number;
    contextualCount: number;
  };
}

function truncate(text: string, max = 95): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function sourceTitleOf(report: CheckReport, sourceId: string): string {
  return report.sources.find((s) => s.id === sourceId)?.title || '';
}

function claimCountPhrase(n: number): string {
  if (n === 0) return 'لا توجد ادعاءات';
  if (n === 1) return 'ادعاء واحد';
  if (n === 2) return 'ادعاءان';
  if (n >= 3 && n <= 10) return `${n} ادعاءات`;
  return `${n} ادعاءً`;
}

function joinParts(parts: string[]): string {
  const clean = parts.filter(Boolean);
  if (clean.length <= 1) return clean[0] || '';
  return `${clean.slice(0, -1).join('، ')}، و${clean[clean.length - 1]}`;
}

export function buildReportBrief(report: CheckReport): ReportBrief {
  const claims = report.claims || [];
  const count = (status: ClaimResult['status']) => claims.filter((c) => c.status === status).length;
  const supported = count('SUPPORTED');
  const partial = count('PARTIALLY_SUPPORTED');
  const contradicted = count('CONTRADICTED');
  const conflicting = count('CONFLICTING_EVIDENCE');
  const outdated = count('OUTDATED');
  const unverified = count('UNVERIFIED') + count('NOT_CHECKED');
  const notApplicable = count('NOT_APPLICABLE');
  const contradictedTotal = contradicted + conflicting;
  const unresolvedTotal = unverified + outdated;
  const checked = claims.length - notApplicable;
  const includedSources = report.sources.filter((s) => s.included !== false);
  const evidenceSourceIds = new Set(
    claims.flatMap((c) => c.evidence.filter((e) => e.relation !== 'context').map((e) => e.sourceId)),
  );
  const evidenceSources = report.research?.sourcesUsedAsEvidence ?? evidenceSourceIds.size;
  const relatedSources = report.research?.sourcesIncluded ?? includedSources.length;
  const excludedSources = report.research?.sourcesExcluded ?? report.sources.filter((s) => s.included === false).length;
  const evidenceCount = claims.reduce((n, c) => n + c.evidence.filter((e) => e.relation !== 'context').length, 0);
  const contextualCount = claims.reduce((n, c) => n + c.evidence.filter((e) => e.relation === 'context').length, 0);
  const linkAttention = report.linkChecks.filter((l) => l.riskSignals.length > 0 || ['blocked', 'unreachable', 'invalid', 'warning'].includes(l.status));

  const topContradictionClaim = claims.find((c) => c.status === 'CONTRADICTED') || claims.find((c) => c.status === 'CONFLICTING_EVIDENCE') || null;
  const topConcernClaim = topContradictionClaim
    || claims.find((c) => c.status === 'OUTDATED')
    || claims.find((c) => c.status === 'PARTIALLY_SUPPORTED')
    || claims.find((c) => c.status === 'UNVERIFIED')
    || null;

  const statusGuide =
    report.status === 'SUPPORTED'
      ? 'الادعاءات التي أمكن فحصها وجدنا ما يدعمها في المصادر. هذا لا يعني ضمان صحة الإعلان كاملًا؛ فراجع دائمًا الموقع الرسمي للجهة.'
      : report.status === 'CONFLICT_FOUND'
        ? 'ظهر تعارض بين أحد ادعاءات الإعلان وما ورد في مصدر متاح. اقرأ الادعاء المتعارض ومقتطف الدليل وتاريخ المصدر، وتحقق من الجهة قبل أي خطوة.'
        : report.status === 'MIXED'
          ? 'بعض الادعاءات مدعومة بالأدلة وبعضها متعارض أو جزئي أو غير محسوم. لا تعتمد على الإعلان كاملًا؛ راجع التفاصيل واحدة تلو الأخرى.'
          : report.status === 'CHECK_FAILED'
            ? 'تعذر إكمال الفحص تقنيًا. هذه النتيجة لا تحكم على الإعلان؛ أعد المحاولة أو تحقق يدويًا.'
            : 'لم نجد أدلة كافية للحكم. غياب الدليل لا يعني أن الإعلان مزيف، لكنه يعني أنك تحتاج إلى التحقق يدويًا من الجهة.';

  let title: string;
  let description: string;
  let keyAlert: string;
  let nextAction: string;

  if (report.status === 'CHECK_FAILED') {
    title = 'تعذر إكمال الفحص هذه المرة';
    description = 'لم نتمكن من الوصول إلى نتيجة موثوقة بسبب خطأ تقني. هذه النتيجة لا تقول إن الإعلان مزيف أو صحيح.';
    keyAlert = report.limitations[0] || 'لم تكتمل مراحل الفحص، لذلك لا تعتمد على هذه الصفحة للحكم على الإعلان.';
    nextAction = 'أعد المحاولة بعد قليل، أو تحقق من الجهة عبر موقعها الرسمي.';
  } else if (checked === 0) {
    title = 'لم نعثر على ادعاءات قابلة للفحص';
    description = 'النص قصير أو وصفي، ولم نستخرج منه تفاصيل مستقلة يمكن مقارنتها بمصادر خارجية.';
    keyAlert = 'غياب الادعاءات لا يعني أن الإعلان صحيح أو خاطئ؛ أضف نص الإعلان كاملًا أو رابطه الرسمي لفحص أوضح.';
    nextAction = 'أعد الفحص بنص أوضح، أو تحقق يدويًا من الجهة.';
  } else if (report.status === 'SUPPORTED') {
    title = 'الإعلان مدعوم بالأدلة المتاحة';
    description = `فُحص ${claimCountPhrase(checked)}، ووجدنا ما يدعمها في المصادر التي أمكن جلبها. هذا لا يغطي كل تفاصيل الإعلان ولا يضمن صحته كاملة.`;
    keyAlert = 'الأدلة تدعم ما أمكن فحصه فقط. راجع المصادر الرسمية بنفسك قبل التقديم أو مشاركة بياناتك.';
    nextAction = 'راجع الأدلة ثم افتح صفحة الجهة الرسمية للتأكد من الشروط والموعد.';
  } else if (report.status === 'CONFLICT_FOUND') {
    title = 'وجدنا تعارضًا يحتاج إلى مراجعة قبل الاعتماد على الإعلان';
    description = `${joinParts([
      contradicted ? `${claimCountPhrase(contradicted)} يتعارض مع الأدلة` : '',
      conflicting ? `${claimCountPhrase(conflicting)} لديه أدلة متعارضة` : '',
      supported ? `${claimCountPhrase(supported)} مدعوم` : '',
      partial ? `${claimCountPhrase(partial)} مدعوم جزئيًا` : '',
    ])}. لم نحسم التعارض لصالح الإعلان؛ راجع الأدلة وتاريخ كل مصدر.`;
    keyAlert = topContradictionClaim
      ? `أهم نقطة: الادعاء «${truncate(topContradictionClaim.text)}» ${topContradictionClaim.status === 'CONFLICTING_EVIDENCE' ? 'لديه أدلة متعارضة' : 'يتعارض مع دليل متاح'}${topContradictionClaim.evidence.find((e) => e.relation === 'contradicts') ? ` (${truncate(sourceTitleOf(report, topContradictionClaim.evidence.find((e) => e.relation === 'contradicts')!.sourceId), 48)})` : ''}.`
      : 'هناك تعارض بين بعض الادعاءات والمصادر المتاحة. راجع الادعاءات المتعارضة قبل أي قرار.';
    nextAction = 'ابدأ بالادعاء المتعارض، واقرأ مقتطف الدليل وتاريخ المصدر، ثم تأكد من الجهة رسميًا.';
  } else if (report.status === 'MIXED') {
    if (contradictedTotal > 0 && (supported + partial) > 0) {
      title = 'الإعلان يحتوي على معلومات مدعومة وأخرى تحتاج إلى مراجعة';
    } else if (contradictedTotal > 0) {
      title = 'بعض ادعاءات الإعلان تتعارض مع الأدلة أو تحتاج إلى مراجعة';
    } else if (partial > 0) {
      title = 'بعض تفاصيل الإعلان مدعومة وبعضها يحتاج إلى تحقق';
    } else {
      title = 'الإعلان يحتوي على معلومات مدعومة وأخرى تحتاج إلى تحقق';
    }
    description = `${joinParts([
      supported ? `${claimCountPhrase(supported)} مدعوم بالكامل` : '',
      partial ? `${claimCountPhrase(partial)} مدعوم جزئيًا` : '',
      contradictedTotal ? `${claimCountPhrase(contradictedTotal)} يحتاج إلى مراجعة` : '',
      unresolvedTotal ? `${claimCountPhrase(unresolvedTotal)} لم نتمكن من حسمه` : '',
    ])}. بعض التفاصيل واضحة، وبعضها يحتاج خطوة تحقق إضافية.`;
    if (topContradictionClaim) {
      keyAlert = `أهم نقطة: الادعاء «${truncate(topContradictionClaim.text)}» ${topContradictionClaim.status === 'CONFLICTING_EVIDENCE' ? 'لديه أدلة متعارضة' : 'يتعارض مع دليل متاح'}. راجعه قبل الاعتماد على الإعلان.`;
    } else if (partial > 0) {
      keyAlert = `أهم نقطة: الادعاء «${truncate(claims.find((c) => c.status === 'PARTIALLY_SUPPORTED')!.text)}» مدعوم جزئيًا فقط، وبعض تفاصيله لم تتأكد.`;
    } else if (unresolvedTotal > 0) {
      keyAlert = `هناك ${claimCountPhrase(unresolvedTotal)} لم نتمكن من تأكيدها أو نفيها. غياب الدليل لا يعني أنها خاطئة، لكنها تحتاج تحققًا يدويًا.`;
    } else {
      keyAlert = 'راجع الادعاءات غير المحسومة والأدلة المرافقة قبل اتخاذ أي قرار.';
    }
    nextAction = topContradictionClaim
      ? 'راجع الادعاء المتعارض أولًا، ثم أكمل الادعاءات غير المحسومة من الموقع الرسمي للجهة.'
      : 'ابدأ بالادعاءات غير المحسومة أو الجزئية وتأكد منها من الموقع الرسمي للجهة.';
  } else {
    title = 'لم نجد أدلة كافية للحكم على الإعلان';
    description = `فُحص ${claimCountPhrase(checked)}، ولم نجد أدلة مباشرة كافية لتأكيدها أو نفيها. غياب الدليل لا يعني أن الإعلان مزيف، لكنه يعني أنك تحتاج إلى التحقق يدويًا.`;
    if (topConcernClaim) {
      keyAlert = topConcernClaim.status === 'OUTDATED'
        ? `أهم نقطة: الادعاء «${truncate(topConcernClaim.text)}» يشير إلى موعد أو تاريخ مضى؛ قد يكون الإعلان من دورة سابقة.`
        : `أهم نقطة: الادعاء «${truncate(topConcernClaim.text)}» لم نجد له دليلًا مباشرًا في المصادر المتاحة.`;
    } else {
      keyAlert = 'لم نجد مصدرًا مباشرًا يؤكد تفاصيل الإعلان أو ينفيها. تحقق من الجهة عبر موقعها الرسمي.';
    }
    nextAction = 'ابحث عن الموقع الرسمي للجهة وتأكد من وجود الإعلان والموعد والشروط قبل التقديم.';
  }

  const primaryCta = checked > 0 || claims.length > 0 ? 'اعرض تفاصيل الادعاءات' : 'راجع حدود النتيجة';

  return {
    title,
    description,
    keyAlert,
    nextAction,
    statusGuide,
    primaryCta,
    topConcernClaim,
    topContradictionClaim,
    linkAttention,
    stats: {
      checked,
      supported,
      partial,
      contradicted,
      conflicting,
      contradictedTotal,
      unresolved: unverified,
      outdated,
      unresolvedTotal,
      notApplicable,
      totalClaims: claims.length,
      relatedSources,
      evidenceSources,
      excludedSources,
      totalSources: report.sources.length,
      linksCount: report.linkChecks.length,
      linksAttention: linkAttention.length,
      evidenceCount,
      contextualCount,
    },
  };
}

export function getSectionContext(key: MizanSectionKey, report: CheckReport, brief: ReportBrief): string {
  switch (key) {
    case 'summary':
      return 'هذه خلاصة التقرير. ابدأ منها: تعرف حالة الإعلان وأهم نقطة تحتاج انتباه قبل قراءة التفاصيل.';
    case 'claims':
      return `كل ادعاء هنا يُقيَّم بشكل منفصل؛ لذلك قد تجد تفاصيل مدعومة وأخرى غير محسومة في الإعلان نفسه. ${brief.stats.checked ? `فُحص ${claimCountPhrase(brief.stats.checked)}.` : ''}`.trim();
    case 'sources':
      return 'وجود مصدر في التقرير لا يعني أنه دليل إثبات. المهم هو علاقته بادعاء محدد وسبب قبوله أو استبعاده.';
    case 'links':
      return report.linkChecks.some((l) => ['blocked', 'unreachable'].includes(l.status) || l.pageStatus === 'blocked')
        ? 'تعذر الوصول إلى رابط لا يعني بالضرورة أنه مزيف. راجع ملاحظات الفحص ومؤشرات الخطر إن وُجدت.'
        : 'راجع الروابط التي وردت في الإعلان، ونوع الصفحة التي انتهى إليها كل رابط وملاحظات الفحص.';
    case 'research':
      return 'هذا ملخص البحث: كم استعلامًا نُفذ، وكم نتيجة ومصدرًا جُمع، وما الذي استُبعد ولماذا. كثرة النتائج لا تعني بالضرورة جودة تحقق أعلى.';
    case 'stages':
      return 'هنا مراحل الفحص وسجل التدقيق. يمكنك معرفة أي خطوة اكتملت وما الذي حدث فيها دون الدخول في تفاصيل تقنية.';
    case 'limits':
      return 'هذه حدود التحليل والقيود التي أثرت على النتيجة. من المهم قراءتها قبل اتخاذ أي قرار.';
    case 'manual':
      return 'هذه خطوات مقترحة للتحقق اليدوي. استخدمها للتأكد من الجهة والموعد والشروط من المصدر الرسمي.';
    case 'input':
      return 'هنا الكيانات المستخرجة من الإعلان والنص الذي فُحص. وجود كلمة أو رقم هنا لا يعني أن الفحص أثبته.';
    default:
      return 'أنا ميزان، أساعدك تقرأ نتيجة الفحص وأوصلّك للقسم المناسب.';
  }
}

export function buildMizanSections(report: CheckReport, brief: ReportBrief, options: { hasInputSection: boolean; hasResearch: boolean; hasStages: boolean }): ReportSectionMeta[] {
  const sections: ReportSectionMeta[] = [
    { key: 'summary', label: 'خلاصة النتيجة', elementId: 'report-summary', context: getSectionContext('summary', report, brief) },
    { key: 'claims', label: 'الادعاءات والأدلة', elementId: 'report-section-claims', buttonId: 'report-claims-toggle', context: getSectionContext('claims', report, brief) },
    { key: 'sources', label: 'المصادر', elementId: 'report-section-sources', buttonId: 'report-sources-toggle', context: getSectionContext('sources', report, brief) },
  ];
  if (report.linkChecks.length > 0) {
    sections.push({ key: 'links', label: 'مراجعة الروابط', elementId: 'report-section-links', buttonId: 'report-links-toggle', context: getSectionContext('links', report, brief) });
  }
  if (options.hasResearch) {
    sections.push({ key: 'research', label: 'ملخص البحث', elementId: 'report-section-research', buttonId: 'report-research-toggle', context: getSectionContext('research', report, brief) });
  }
  if (options.hasStages) {
    sections.push({ key: 'stages', label: 'مراحل الفحص', elementId: 'report-section-stages', buttonId: 'report-stages-toggle', context: getSectionContext('stages', report, brief) });
  }
  sections.push({ key: 'limits', label: 'حدود التحليل', elementId: 'report-section-limits', buttonId: 'report-limits-toggle', context: getSectionContext('limits', report, brief) });
  sections.push({ key: 'manual', label: 'خطوات التحقق اليدوي', elementId: 'report-section-manual', buttonId: 'report-manual-toggle', context: getSectionContext('manual', report, brief) });
  if (options.hasInputSection) {
    sections.push({ key: 'input', label: 'الكيانات والنص', elementId: 'report-section-input', buttonId: 'report-input-toggle', context: getSectionContext('input', report, brief) });
  }
  return sections;
}

export interface TourStep {
  id: string;
  targetId: string;
  title: string;
  body: string;
  sectionKey?: ReportSectionKey;
}

export function buildTourSteps(report: CheckReport, brief: ReportBrief): TourStep[] {
  const steps: TourStep[] = [
    {
      id: 'summary',
      targetId: 'report-summary',
      title: 'ابدأ من الخلاصة',
      body: `هنا تعرف النتيجة بسرعة: ${brief.title}. النقطة الأهم ظاهرة أيضًا بدون فتح التفاصيل.`,
    },
    {
      id: 'claims',
      targetId: 'report-claims-toggle',
      title: 'تفاصيل الادعاءات والأدلة',
      body: 'اضغط هنا لفتح كل ادعاء على حدة. ستجد الأدلة المؤيدة والمتعارضة والسياقية، وحدود التحقق لكل ادعاء.',
      sectionKey: 'claims',
    },
    {
      id: 'sources',
      targetId: 'report-sources-toggle',
      title: 'المصادر التي وجدناها',
      body: 'هنا المصادر ذات الصلة والمستبعدة مع سبب كل قرار. عدد المصادر ليس درجة ثقة؛ الأهم علاقتها بالادعاء.',
      sectionKey: 'sources',
    },
  ];
  if (report.linkChecks.length > 0) {
    steps.push({
      id: 'links',
      targetId: 'report-links-toggle',
      title: 'فحص الروابط المباشرة',
      body: 'هنا تعرف هل الرابط يعمل، وإلى أين يحول، وهل يحتاج تسجيل دخول. تعذر الوصول لا يعني أن الرابط مزيف.',
      sectionKey: 'links',
    });
  }
  steps.push({
    id: 'limits',
    targetId: 'report-limits-toggle',
    title: 'حدود التحليل',
    body: 'اقرأ هذه القيود قبل اتخاذ قرار. هي توضح ما استطاع الفحص تغطيته وما بقي خارج نطاقه.',
    sectionKey: 'limits',
  });
  return steps;
}

export function buildQuickSuggestions(report: CheckReport, brief: ReportBrief): Array<{ id: string; label: string }> {
  const out: Array<{ id: string; label: string }> = [];
  if (brief.topContradictionClaim) {
    out.push({ id: 'explain_contradiction', label: 'ليه فيه ادعاء متعارض؟' });
  } else if (brief.stats.unresolvedTotal > 0) {
    out.push({ id: 'explain_unresolved', label: `ليه ${claimCountPhrase(brief.stats.unresolvedTotal)} غير محسومة؟` });
  } else {
    out.push({ id: 'explain_result', label: 'اشرحلي معنى النتيجة' });
  }
  if (report.claims.length > 0) out.push({ id: 'open_claims', label: 'افتح تفاصيل الادعاءات' });
  if (brief.stats.totalSources > 0) out.push({ id: 'open_sources', label: 'ورّيني المصادر' });
  if (report.linkChecks.length > 0) out.push({ id: 'open_links', label: brief.linkAttention.length ? `إيه ملاحظات الروابط؟ (${brief.linkAttention.length})` : 'راجع الروابط المباشرة' });
  out.push({ id: 'open_limits', label: 'إيه حدود التحقق؟' });
  out.push({ id: 'start_tour', label: 'جولة سريعة في التقرير' });
  return out.slice(0, 6);
}

export function getSuggestionAnswer(id: string, report: CheckReport, brief: ReportBrief): string {
  const top = brief.topContradictionClaim;
  switch (id) {
    case 'explain_contradiction':
      if (!top) return brief.statusGuide;
      return `الادعاء «${truncate(top.text, 110)}» ${top.status === 'CONFLICTING_EVIDENCE' ? 'لديه أدلة مؤيدة وأخرى متعارضة' : 'يتعارض مع دليل في مصدر متاح'}. لم نحسم النتيجة تلقائيًا؛ افتح الادعاء واقرأ مقتطف الدليل وتاريخ المصدر، ثم تحقق من الجهة الرسمية.`;
    case 'explain_unresolved':
      return `هناك ${claimCountPhrase(brief.stats.unresolvedTotal)} لم نجد لها دليلًا مباشرًا كافيًا. هذا لا يعني أنها خاطئة؛ غالبًا لم تصل المصادر إلى التفصيل نفسه أو لم تُجلب صفحات كافية. افتح الادعاءات لترى حدود كل ادعاء.`;
    case 'open_claims':
      return getSectionContext('claims', report, brief);
    case 'open_sources':
      return getSectionContext('sources', report, brief);
    case 'open_links':
      return getSectionContext('links', report, brief);
    case 'open_limits':
      return getSectionContext('limits', report, brief);
    case 'open_manual':
      return getSectionContext('manual', report, brief);
    default:
      return `${brief.description} ${brief.nextAction}`;
  }
}
