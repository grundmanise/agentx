package evals

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"

	"github.com/grundmanise/agentx/apps/cli/internal/gitx"
	"github.com/grundmanise/agentx/apps/cli/internal/home"
)

// agentDirs are where a project keeps what its agents read: skills, hooks,
// servers and settings. A copy of a folder has none of them, so that the
// skill under test is the only one of the two sides that differs.
var agentDirs = []string{".claude", ".agents", ".codex"}

// MaxFolder is the most a folder with no git repository may hold: it is
// copied for every run.
const MaxFolder = 500 << 20

// ErrTooLarge is the refusal of a folder over MaxFolder.
var ErrTooLarge = errors.New("the folder holds over 500 MB and is no git repository")

// Workspace is the folder an eval's runs start from.
type Workspace struct {
	git     *gitx.Runner
	dir     string // temporary; everything below is in it
	base    string // the folder as the runs get it
	sub     string // where in it the agent starts
	start   string // the commit the base is at, "" when it has none
	snap    string // the repository the files are compared in
	tree    string // the base's files there
	exclude string // the user's global ignore file
}

// Open copies folder into dir, a temporary directory of the caller's, for
// runs to start from; an empty folder for "".
//
// A folder in a git repository is copied as git sees it: the commits, every
// branch and tag, the edits not committed and the new files, and neither
// what git ignores nor the remotes, so that no run can push. Its objects are
// read where they are.
func Open(ctx context.Context, git *gitx.Runner, folder, dir, exclude string) (*Workspace, error) {
	w := &Workspace{git: git, dir: dir, base: filepath.Join(dir, "base"), snap: filepath.Join(dir, "snap"), exclude: exclude}
	if err := os.Mkdir(w.base, 0o755); err != nil {
		return nil, err
	}
	if folder != "" {
		if err := w.fill(ctx, folder); err != nil {
			return nil, err
		}
	}
	if _, err := git.InCheckout(ctx, dir, "init", "-q", "--bare", w.snap); err != nil {
		return nil, err
	}
	if err := appendFile(filepath.Join(w.snap, "info", "exclude"), strings.Join(agentDirs, "/\n")+"/\nnode_modules/\n"); err != nil {
		return nil, err
	}
	tracked := ""
	if w.start != "" {
		objects, err := os.ReadFile(filepath.Join(w.base, ".git", "objects", "info", "alternates"))
		if err != nil {
			return nil, err
		}
		if err := appendFile(filepath.Join(w.snap, "objects", "info", "alternates"), string(objects)); err != nil {
			return nil, err
		}
		tracked = w.start + "^{tree}"
	}
	var err error
	w.tree, err = w.snapshot(ctx, w.base, tracked, func(wt *gitx.WorkTree) (string, error) { return wt.WriteTree(ctx) })
	return w, err
}

func (w *Workspace) fill(ctx context.Context, folder string) error {
	folder, err := filepath.EvalSymlinks(folder)
	if err != nil {
		return err
	}
	top, err := w.git.InCheckout(ctx, folder, "rev-parse", "--show-toplevel")
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil {
		if err := withinMax(folder); err != nil {
			return err
		}
		if err := copyTree(ctx, folder, w.base); err != nil {
			return err
		}
		return w.dropAgentDirs()
	}
	top = strings.TrimSpace(top)
	if w.sub, err = filepath.Rel(top, folder); err != nil {
		return err
	}
	if err := w.copyRepository(ctx, top); err != nil {
		return err
	}
	if err := w.copyEdits(ctx, top); err != nil {
		return err
	}
	// git goes on as if the tracked files of the agents were there.
	pathspecs := []string{"ls-files", "-z", "--"}
	for _, d := range agentDirs {
		pathspecs = append(pathspecs, ":(glob)**/"+d, ":(glob)**/"+d+"/**")
	}
	tracked, err := w.git.InCheckout(ctx, w.base, pathspecs...)
	if err != nil {
		return err
	}
	if tracked != "" {
		if _, err := w.git.InCheckoutInput(ctx, w.base, strings.NewReader(tracked), "update-index", "-z", "--skip-worktree", "--stdin"); err != nil {
			return err
		}
	}
	if err := w.dropAgentDirs(); err != nil {
		return err
	}
	// The skill's own folder is no change of the run's.
	return appendFile(filepath.Join(w.base, ".git", "info", "exclude"), strings.Join(agentDirs, "/\n")+"/\n")
}

// copyRepository makes the base a repository that holds what the one at top
// holds, at the commit it is at.
func (w *Workspace) copyRepository(ctx context.Context, top string) error {
	if _, err := w.git.InCheckout(ctx, w.base, "init", "-q"); err != nil {
		return err
	}
	at := func(name string) (string, error) {
		out, err := w.git.InCheckout(ctx, top, "rev-parse", "--path-format=absolute", "--git-path", name)
		return strings.TrimSpace(out), err
	}
	objects, err := at("objects")
	if err != nil {
		return err
	}
	if err := appendFile(filepath.Join(w.base, ".git", "objects", "info", "alternates"), objects+"\n"); err != nil {
		return err
	}
	shallow, err := at("shallow")
	if err != nil {
		return err
	}
	if b, err := os.ReadFile(shallow); err == nil {
		if err := os.WriteFile(filepath.Join(w.base, ".git", "shallow"), b, 0o644); err != nil {
			return err
		}
	}
	refs, err := w.git.InCheckout(ctx, top, "for-each-ref", "--format=%(if)%(symref)%(then)%(else)create %(refname) %(objectname)%(end)", "refs/heads", "refs/tags", "refs/remotes")
	if err != nil {
		return err
	}
	var create strings.Builder
	for line := range strings.Lines(refs) {
		if strings.TrimSpace(line) != "" {
			create.WriteString(line)
		}
	}
	if create.Len() > 0 {
		if _, err := w.git.InCheckoutInput(ctx, w.base, strings.NewReader(create.String()), "update-ref", "--stdin"); err != nil {
			return err
		}
	}
	commit, err := w.git.InCheckout(ctx, top, "rev-parse", "-q", "--verify", "HEAD^{commit}")
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err == nil {
		w.start = strings.TrimSpace(commit)
	}
	if branch, err := w.git.InCheckout(ctx, top, "symbolic-ref", "-q", "HEAD"); err == nil {
		_, err = w.git.InCheckout(ctx, w.base, "symbolic-ref", "HEAD", strings.TrimSpace(branch))
		if err != nil {
			return err
		}
	} else if _, err := w.git.InCheckout(ctx, w.base, "update-ref", "--no-deref", "HEAD", w.start); err != nil {
		return err
	}
	if w.start == "" {
		return nil
	}
	_, err = w.git.InCheckout(ctx, w.base, "reset", "-q", "--hard")
	return err
}

// copyEdits brings over what the checkout at top holds beside its commit.
func (w *Workspace) copyEdits(ctx context.Context, top string) error {
	lists := [][]string{{"-c", "core.excludesFile=" + w.exclude, "ls-files", "-z", "--others", "--exclude-standard"}}
	if w.start == "" {
		lists = append(lists, []string{"ls-files", "-z"})
	} else {
		lists = append(lists, []string{"diff", "--name-only", "--no-renames", "--ignore-submodules", "-z", "HEAD"})
	}
	for _, args := range lists {
		out, err := w.git.InCheckout(ctx, top, args...)
		if err != nil {
			return err
		}
		for path := range strings.SplitSeq(strings.TrimRight(out, "\x00"), "\x00") {
			if path == "" {
				continue
			}
			if err := w.copyEdit(top, path); err != nil {
				return err
			}
		}
	}
	// The folder the agent starts in is a directory in the checkout, and may
	// be a link in the commit.
	if link := blocker(w.base, filepath.Join(w.sub, "file")); link != "" {
		return os.Remove(link)
	}
	return nil
}

// copyEdit makes path in the base what it is in the checkout at top. A link
// above it is followed on neither side: it may lead out of the base.
func (w *Workspace) copyEdit(top, path string) error {
	to, link := filepath.Join(w.base, path), blocker(w.base, path)
	_, err := os.Lstat(filepath.Join(top, path))
	if blocker(top, path) != "" || errors.Is(err, fs.ErrNotExist) {
		if link != "" {
			return nil
		}
		return os.RemoveAll(to)
	}
	if err != nil {
		return err
	}
	if link != "" {
		if err := os.Remove(link); err != nil {
			return err
		}
	}
	return copyFile(filepath.Join(top, path), to)
}

// blocker is what stands in root where path needs a directory: a link or a
// file, "" for nothing.
func blocker(root, path string) string {
	at := root
	parts := strings.Split(filepath.Clean(path), string(filepath.Separator))
	for _, part := range parts[:len(parts)-1] {
		at = filepath.Join(at, part)
		info, err := os.Lstat(at)
		if err != nil {
			return ""
		}
		if !info.IsDir() {
			return at
		}
	}
	return ""
}

// dropAgentDirs removes the agents' directories, wherever in the base.
func (w *Workspace) dropAgentDirs() error {
	return filepath.WalkDir(w.base, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		switch {
		case slices.Contains(agentDirs, d.Name()):
			err = os.RemoveAll(path)
		case d.Name() != ".git":
			return nil
		}
		if err == nil && d.IsDir() {
			return fs.SkipDir
		}
		return err
	})
}

// Folder is the copy of the base one run works in.
type Folder struct {
	w    *Workspace
	root string
	Dir  string // where the agent starts
}

// Folder copies the base as the folder called name, which says nothing of
// the run to the agent that reads its own path.
func (w *Workspace) Folder(ctx context.Context, name string) (*Folder, error) {
	root := filepath.Join(w.dir, name)
	if err := os.Mkdir(root, 0o755); err != nil {
		return nil, err
	}
	if err := copyTree(ctx, w.base, root); err != nil {
		return nil, err
	}
	dir := filepath.Join(root, w.sub)
	// A folder whose files git all ignores is not in the copy.
	return &Folder{w: w, root: root, Dir: dir}, os.MkdirAll(dir, 0o755)
}

// Work is what the run that said answer left in the folder.
func (f *Folder) Work(ctx context.Context, answer string) (Work, error) {
	work := Work{Answer: answer}
	patch, err := f.w.snapshot(ctx, f.root, f.w.tree, func(wt *gitx.WorkTree) (string, error) {
		_, patch, err := wt.DiffCached(ctx, f.w.tree)
		return patch, err
	})
	if err != nil {
		return work, err
	}
	work.Diff = strings.ToValidUTF8(patch, "\uFFFD")
	if f.w.start != "" {
		messages, err := f.w.git.InCheckout(ctx, f.root, "log", "--reverse", "--format=%B", f.w.start+"..HEAD")
		if err != nil {
			return work, err
		}
		if messages = strings.TrimSpace(messages); messages != "" {
			work.Answer += "\n\nCommit messages:\n\n" + messages
		}
	}
	return work, nil
}

// snapshot records the files of dir, those of the tree tracked also when git
// ignores them, and hands the work tree to read.
func (w *Workspace) snapshot(ctx context.Context, dir, tracked string, read func(wt *gitx.WorkTree) (string, error)) (string, error) {
	wt, err := w.git.NewWorkTree(w.snap, dir, w.exclude)
	if err != nil {
		return "", err
	}
	defer wt.Close()
	if tracked != "" {
		if err := wt.Load(ctx, tracked); err != nil {
			return "", err
		}
	}
	if err := wt.AddAll(ctx); err != nil {
		return "", err
	}
	return read(wt)
}

func withinMax(folder string) error {
	var size int64
	return filepath.WalkDir(folder, func(_ string, d fs.DirEntry, err error) error {
		if err != nil || !d.Type().IsRegular() {
			return err
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		if size += info.Size(); size > MaxFolder {
			return ErrTooLarge
		}
		return nil
	})
}

// copyTree copies what from holds into to, sharing the blocks where the
// file system can.
func copyTree(ctx context.Context, from, to string) error {
	args := []string{"-R", "-p", "--reflink=auto"}
	if runtime.GOOS == "darwin" {
		args = []string{"-R", "-p", "-c"}
	}
	cmd := exec.CommandContext(ctx, "/bin/cp", append(args, from+"/.", to)...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return fmt.Errorf("cannot copy the folder: %s", strings.TrimSpace(stderr.String()))
	}
	return nil
}

// copyFile makes to what from is: a file, a link, or not there.
func copyFile(from, to string) error {
	info, err := os.Lstat(from)
	if errors.Is(err, fs.ErrNotExist) {
		return os.RemoveAll(to)
	}
	if err != nil {
		return err
	}
	if info.IsDir() { // a repository in the repository, or what was a file or a link
		if was, err := os.Lstat(to); err == nil && !was.IsDir() {
			return os.Remove(to)
		}
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
		return err
	}
	if err := os.RemoveAll(to); err != nil {
		return err
	}
	if info.Mode()&fs.ModeSymlink != 0 {
		target, err := os.Readlink(from)
		if err != nil {
			return err
		}
		return os.Symlink(target, to)
	}
	if !info.Mode().IsRegular() {
		return nil
	}
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, info.Mode().Perm())
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	return errors.Join(err, out.Close())
}

func appendFile(path, text string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_APPEND, 0o644)
	if err != nil {
		return err
	}
	_, err = f.WriteString(text)
	return errors.Join(err, f.Close())
}

// Close removes the folder.
func (f *Folder) Close() { _ = home.RemoveTree(f.root) }
