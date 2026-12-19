import {
  BookOpen, FlaskConical, Calculator, Globe2, Code2, Languages, HeartPulse, Scale, Palette, Music, Atom, Brain,
  Landmark, Leaf, Cpu, GraduationCap, Layers,
} from 'lucide-react';

const ICONS = {
  BookOpen, FlaskConical, Calculator, Globe2, Code2, Languages, HeartPulse, Scale, Palette, Music, Atom, Brain,
  Landmark, Leaf, Cpu, GraduationCap, Layers,
};

export const SUBJECT_ICON_NAMES = [
  'BookOpen', 'FlaskConical', 'Calculator', 'Globe2', 'Code2', 'Languages', 'HeartPulse', 'Scale', 'Palette',
  'Music', 'Atom', 'Brain', 'Landmark', 'Leaf', 'Cpu', 'GraduationCap',
];

export function SubjectIcon({ name = 'BookOpen', className = 'h-4 w-4', strokeWidth = 1.8 }) {
  const Icon = ICONS[name] || BookOpen;
  return <Icon className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
}

export default SubjectIcon;
