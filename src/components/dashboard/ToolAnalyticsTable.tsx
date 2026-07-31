import React, { useState } from 'react';
import { SkillMetric, ToolMetric } from '../../lib/analyticsStore';
import { Wrench, Zap, Search, CheckCircle, AlertTriangle, Clock } from 'lucide-react';

interface ToolAnalyticsTableProps {
  tools: ToolMetric[];
  skills: SkillMetric[];
}

export const ToolAnalyticsTable: React.FC<ToolAnalyticsTableProps> = ({ tools, skills }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'tools' | 'skills'>('tools');

  const filteredTools = tools.filter((t) => t.toolName.toLowerCase().includes(searchQuery.toLowerCase()));
  const filteredSkills = skills.filter((s) => s.skillName.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <div className="bg-dark-800/60 backdrop-blur-md border border-dark-700/60 rounded-2xl p-6 shadow-xl space-y-4">
      {/* Table Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-dark-700/60">
        <div className="flex items-center gap-3">
          <div className="flex bg-dark-900/80 p-1 rounded-xl border border-dark-700">
            <button
              onClick={() => setActiveTab('tools')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === 'tools'
                  ? 'bg-emerald-500 text-slate-950 shadow-md'
                  : 'text-dark-400 hover:text-white'
              }`}
            >
              Tools ({tools.length})
            </button>
            <button
              onClick={() => setActiveTab('skills')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === 'skills'
                  ? 'bg-emerald-500 text-slate-950 shadow-md'
                  : 'text-dark-400 hover:text-white'
              }`}
            >
              Skills ({skills.length})
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative min-w-[220px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-dark-400" />
          <input
            type="text"
            placeholder="Search tools or skills..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-dark-900/80 border border-dark-700 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder-dark-500 focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {/* Tools Table View */}
      {activeTab === 'tools' && (
        <div className="overflow-x-auto">
          {filteredTools.length === 0 ? (
            <div className="text-center py-8 text-dark-400 text-xs">
              No tool execution records found matching "{searchQuery}"
            </div>
          ) : (
            <table className="w-full text-left text-xs text-dark-300">
              <thead className="bg-dark-900/50 text-dark-400 font-semibold uppercase tracking-wider text-[10px] border-b border-dark-700/60">
                <tr>
                  <th className="py-3 px-4">Tool Name</th>
                  <th className="py-3 px-4">Executions</th>
                  <th className="py-3 px-4">Success Rate</th>
                  <th className="py-3 px-4">Avg Duration</th>
                  <th className="py-3 px-4">Last Used</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-700/30">
                {filteredTools.map((tool) => {
                  const successRate = tool.callCount > 0 ? Math.round((tool.successCount / tool.callCount) * 100) : 100;
                  return (
                    <tr key={tool.toolName} className="hover:bg-dark-700/30 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium text-emerald-400 flex items-center gap-2">
                        <Wrench className="w-3.5 h-3.5 text-dark-400" />
                        {tool.toolName}
                      </td>
                      <td className="py-3 px-4 font-bold text-white">{tool.callCount}</td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5">
                          {successRate >= 90 ? (
                            <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                          )}
                          <span className={successRate >= 90 ? 'text-emerald-400' : 'text-amber-400'}>
                            {successRate}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-dark-300 font-mono">
                        {tool.avgDurationMs > 0 ? `${tool.avgDurationMs} ms` : '—'}
                      </td>
                      <td className="py-3 px-4 text-dark-400 text-[11px]">
                        {new Date(tool.lastUsedTimestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Skills Table View */}
      {activeTab === 'skills' && (
        <div className="overflow-x-auto">
          {filteredSkills.length === 0 ? (
            <div className="text-center py-8 text-dark-400 text-xs">
              No skill invocation records found matching "{searchQuery}"
            </div>
          ) : (
            <table className="w-full text-left text-xs text-dark-300">
              <thead className="bg-dark-900/50 text-dark-400 font-semibold uppercase tracking-wider text-[10px] border-b border-dark-700/60">
                <tr>
                  <th className="py-3 px-4">Skill Name</th>
                  <th className="py-3 px-4">Triggers</th>
                  <th className="py-3 px-4">Associated Tools</th>
                  <th className="py-3 px-4">Last Triggered</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-700/30">
                {filteredSkills.map((skill) => (
                  <tr key={skill.skillName} className="hover:bg-dark-700/30 transition-colors">
                    <td className="py-3 px-4 font-mono font-medium text-purple-400 flex items-center gap-2">
                      <Zap className="w-3.5 h-3.5 text-purple-400" />
                      {skill.skillName}
                    </td>
                    <td className="py-3 px-4 font-bold text-white">{skill.triggerCount}</td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1">
                        {skill.associatedTools.map((t) => (
                          <span key={t} className="px-2 py-0.5 text-[10px] bg-dark-900 text-dark-300 rounded border border-dark-700">
                            {t}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-dark-400 text-[11px]">
                      {new Date(skill.lastTriggeredTimestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
};
