function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function activeCommunities(project) {
  const items = project?.residentialInventory?.items;
  return Array.isArray(items) ? items.filter((item) => item?.status !== 'deleted') : [];
}

export function nextReportVersion(existing) {
  return (Array.isArray(existing) ? existing : []).reduce((max, item) => Math.max(max, number(item.version)), 0) + 1;
}

export function buildReportSnapshot({ project, issues, photos, analyses, existing, generatedBy, healthReport }) {
  if (healthReport) {
    const { chapters, results, warnings, state } = healthReport;
    if (!Array.isArray(chapters) || chapters.length !== 11 || !chapters.every(c => c.title && Array.isArray(c.items))
        || !Array.isArray(results) || new Set(results.map(t => t.code)).size !== 57 || results.length !== 57
        || !Array.isArray(warnings) || !['初稿','定稿'].includes(state)) throw new Error('报告章节或指标不完整');
    if (state === '定稿' && (warnings.length || chapters.some(c => !c.approved)
        || results.some(t => !['已核定','不适用'].includes(t.state) || !project.healthBook?.results?.[t.code]?.approved))) {
      throw new Error('请先核定指标并校核章节');
    }
  }
  const version = nextReportVersion(existing);
  const projectId = String(project.id);
  const communities = activeCommunities(project);
  const buildings = communities.flatMap((community) => (Array.isArray(community.buildings) ? community.buildings : [])
    .filter((building) => building?.status !== 'deleted'));
  const householdCount = communities.reduce((sum, community) => sum + number(community.householdCount), 0);
  const issueStats = { total: issues.length, high: 0, medium: 0, low: 0 };
  const indicatorCounts = {};
  issues.forEach((issue) => {
    if (issue.severity === 'high') issueStats.high += 1;
    else if (issue.severity === 'low') issueStats.low += 1;
    else issueStats.medium += 1;
    indicatorCounts[issue.indicatorCode] = (indicatorCounts[issue.indicatorCode] || 0) + 1;
  });
  const now = new Date().toISOString();
  const id = `RPT-${projectId}-V${String(version).padStart(4, '0')}`;
  return {
    id,
    projectId,
    version,
    title: healthReport?.title || `${project.name || '未命名项目'}体检报告`,
    reportType: 'comprehensive',
    generatedBy: String(generatedBy || '').trim().slice(0, 120),
    generatedAt: now,
    dataCutoffAt: now,
    status: 'snapshot',
    sourceIds: {
      projectIds: [projectId],
      communityIds: communities.map((item, index) => String(item.id || `community-${index + 1}`)),
      buildingIds: buildings.map((item, index) => String(item.id || `building-${index + 1}`)),
      photoIds: photos.map((item) => String(item.id)),
      analysisIds: analyses.map((item) => String(item.id)),
      issueIds: issues.map((item) => String(item.id))
    },
    snapshot: {
      ...(healthReport ? { healthReport } : {}),
      project: {
        id: projectId,
        name: project.name || '',
        area: project.area || '',
        type: project.type || '',
        administrativeArea: project.administrativeArea || '',
        stage: project.stage || '',
        renewalType: project.renewalType || '',
        responsibleUnit: project.responsibleUnit || '',
        plannedPeriod: project.plannedPeriod || '',
        scope: project.scope || '',
        description: project.desc || '',
        scopeAreaSqKm: number(project.scopeAreaSqKm)
      },
      housing: {
        communityCount: communities.length,
        buildingCount: buildings.length || communities.reduce((sum, item) => sum + number(item.buildingCount), 0),
        householdCount
      },
      photos: {
        total: photos.length,
        archived: photos.filter((item) => item.status === 'archived').length
      },
      analyses: {
        total: analyses.filter((item) => item.status === 'archived').length
      },
      issues: {
        ...issueStats,
        indicatorCounts,
        items: issues.map((issue) => ({ ...issue }))
      },
      communityAnalysis: project.communityAnalysis || null,
      aiReportDraft: project.aiReportDraft || null
    },
    pdfFileId: '',
    schemaVersion: '1.0.0'
  };
}
