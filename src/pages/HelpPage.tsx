import { BookOpen, CheckCircle2, PlayCircle, RotateCcw } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead } from '../components/ui';
import { InstallGuidance } from '../app/InstallPrompt';
import { useTutorial } from '../tutorials/hooks';
import { TUTORIALS } from '../tutorials/content';

export function HelpPage() {
  const tutorial = useTutorial();
  return (
    <>
      <PageHeader
        title="Help and tutorials"
        subtitle="Short written guides for each part of MaSBA. Reopen any of them at any time."
        actions={
          <button className="btn" onClick={tutorial.resetAll} type="button">
            <RotateCcw size={15} /> Reset tutorial progress
          </button>
        }
      />
      <Card data-tour="help-tutorials">
        <CardHead
          title="Learn MaSBA"
          subtitle="Each guide points at the real controls on the screen."
          actions={
            <button
              className="btn btn-primary btn-sm"
              onClick={() => tutorial.start('app-tour', 0)}
              type="button"
            >
              <PlayCircle size={14} /> Start full tour
            </button>
          }
        />
        <div className="tutorial-list">
          {TUTORIALS.map((item) => {
            const done = tutorial.completed(item.id);
            const step = tutorial.lastStep(item.id);
            return (
              <div className="tutorial-row" key={item.id}>
                <span className="tutorial-row-icon">
                  <BookOpen size={17} />
                </span>
                <div>
                  <strong>{item.title}</strong>
                  <p className="muted small">{item.summary}</p>
                </div>
                <span className="row">
                  {done ? (
                    <Badge tone="success">
                      <CheckCircle2 size={12} /> Reviewed
                    </Badge>
                  ) : step > 0 ? (
                    <Badge tone="warning">In progress · step {step + 1}</Badge>
                  ) : (
                    <Badge>Not started</Badge>
                  )}
                  <button
                    className="btn btn-sm"
                    onClick={() => tutorial.start(item.id, done ? 0 : step)}
                    type="button"
                  >
                    {done ? 'Review' : step > 0 ? 'Continue' : 'Start'}
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </Card>
      <Card className="mt-4">
        <CardHead
          title="Install MaSBA"
          subtitle="Open it from your home screen and work offline."
        />
        <InstallGuidance />
      </Card>
    </>
  );
}
