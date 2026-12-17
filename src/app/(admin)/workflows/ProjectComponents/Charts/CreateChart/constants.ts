import { BarChart3, PieChart, TrendingUp, Hash, LayoutGrid } from 'lucide-react';
import type { AggregationOption, ChartTypeOption } from './types';

export const CHART_TYPES: ChartTypeOption[] = [
  { id: 'pie', label: 'Pie Chart', icon: PieChart, description: 'Show proportions by category' },
  { id: 'bar', label: 'Bar Chart', icon: BarChart3, description: 'Compare values across categories' },
  { id: 'line', label: 'Line Chart', icon: TrendingUp, description: 'Track trends over time' },
  { id: 'number', label: 'Number Card', icon: Hash, description: 'Display one headline metric' },
  { id: 'pivot', label: 'Pivot', icon: LayoutGrid, description: 'Analyze values across rows and columns' },
];

export const AGGREGATIONS: AggregationOption[] = [
  { id: 'count', label: 'Count', description: 'Number of rows in each group' },
  { id: 'sum', label: 'Sum', description: 'Total of a numeric column' },
  { id: 'avg', label: 'Average', description: 'Mean of a numeric column' },
];
