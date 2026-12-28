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

// The API is packaged independently of the static site. Check the ordered data
// keys as well as the sequence, so a legacy metric can't fill a new slot.
const manualRevision = '2026-05';
const codes2026 = [
  'H01', 'H02', 'H03', 'H04', 'H06', 'H08', 'H09', 'H10',
  'N09', 'N10', 'N11', 'N12', 'M18', 'N14', 'N15', 'M22', 'M23', 'M24',
  'B24', 'B26', 'B27', 'B28', 'B29', 'B32', 'B33', 'B34',
  'N27', 'N28', 'C36', 'C37', 'C42', 'C44', 'N33', 'C45', 'C46', 'N36', 'N37', 'N38', 'N39', 'C53', 'N41', 'C47', 'N43', 'N44', 'N45', 'N46', 'N47', 'C48', 'N49', 'N50', 'C54', 'C55', 'C56',
  'R54', 'R55'
];
function matchesStandard(project, report) {
  const version = report.standardVersion || 'legacy-57';
  const stored = project.healthBook;
  if (stored?.standardVersion && stored.standardVersion !== version) return false;
  if (version === '2026') {
    if (!stored?.standardVersion && Object.keys(stored?.results || {}).length) return false;
    // Existing snapshots are read as stored. New reports may only use the
    // handbook revision, including all 29 city indicators in the same dimension.
    if (report.revision !== manualRevision || report.results.length !== codes2026.length) return false;
    return report.results.every((t, i) => {
      const dim = i < 8 ? '住房' : i < 18 ? '小区（社区）' : i < 26 ? '街区' : '城区（城市）';
      if (t?.code !== codes2026[i] || String(t.seq) !== String(i + 1)
          || t.revision !== manualRevision || t.dimension !== dim) return false;
      if (!['已核定', '不适用'].includes(t.state)) return true;
      const row = stored?.results?.[t.code];
      if (!row?.approved || row.revision !== manualRevision || row.basis !== t.basis
          || row.name !== t.name || row.unit !== t.unit || row.value !== t.value) return false;
      if (t.state === '不适用') return row.mode === '不适用';
      if (row.mode === '不适用') return false;
      if (['N28', 'C42'].includes(t.code) && !/^[12]\d{3}$/.test(row.dataYear)) return false;
      if (t.code === 'C54' && !row.confirmMeasure) return false;
      if (['C53', 'R54'].includes(t.code) && (!row.detail || row.detail !== t.detail)) return false;
      return true;
    });
  }
  return version === 'legacy-57' && report.results.length === 57
    && new Set(report.results.map(t => t.code)).size === 57;
}

export function buildReportSnapshot({ project, issues, photos, analyses, existing, generatedBy, healthReport }) {
  if (healthReport) {
    const { chapters, results, warnings, state } = healthReport;
    if (!Array.isArray(chapters) || chapters.length !== 11 || !chapters.every(c => c.title && Array.isArray(c.items))
        || !Array.isArray(results) || !matchesStandard(project, healthReport)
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
