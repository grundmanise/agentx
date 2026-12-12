package scan

import (
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
)

// Sighting is one placement of a skill as one configuration sees it: a
// placement in a skill directory the configuration reads, or in a plugin
// installed in it.
type Sighting struct {
	Placement
	Skill         *Skill
	Configuration string
	Plugin        string // the plugin's name, for a placement inside a plugin
	BuiltIn       bool   // the configuration's agent installed it itself: in its built-in skills directory, or in a plugin it installed
}

// Sightings joins the placements of the inventory's skills with the
// configurations that see them, sorted by configuration, then path. A
// configuration that reaches one directory through two of the directories
// it reads loads it once, as Cursor reaches a library skill through a link
// to it in ~/.cursor/skills, and sees it once: at the library, else at the
// first of the paths.
// An inventory a scan read joins them once, on the first call, and every
// copy of it shares the result: a listing asks once for each library skill.
func (inv *Inventory) Sightings() []Sighting {
	if inv.joined == nil {
		return inv.join()
	}
	inv.joined.once.Do(func() { inv.joined.all = inv.join() })
	return inv.joined.all
}

// joined holds the sightings of an inventory once they are joined.
type joined struct {
	once sync.Once
	all  []Sighting
}

func (inv *Inventory) join() []Sighting {
	var found []Sighting
	for i := range inv.Skills {
		node := &inv.Skills[i]
		for _, p := range node.Placements {
			if plugin, at, ok := inv.pluginAt(node, p); ok {
				found = append(found, Sighting{Placement: p, Skill: node, Configuration: at.Configuration, Plugin: plugin.Name, BuiltIn: at.BuiltIn})
				continue
			}
			for _, conf := range inv.Configurations {
				if slices.Contains(conf.SkillDirs, filepath.Dir(p.Path)) {
					found = append(found, Sighting{Placement: p, Skill: node, Configuration: conf.ID, BuiltIn: node.Origin.Kind == OriginAgent})
				}
			}
		}
	}
	library := inv.Machine.Library
	sort.SliceStable(found, func(i, j int) bool {
		a, b := found[i], found[j]
		if a.Configuration != b.Configuration {
			return a.Configuration < b.Configuration
		}
		if inA, inB := filepath.Dir(a.Path) == library, filepath.Dir(b.Path) == library; inA != inB {
			return inA
		}
		return a.Path < b.Path
	})
	kept := found[:0]
	loaded := map[[2]string]bool{}
	for _, s := range found {
		key := [2]string{s.Configuration, s.ResolvedPath}
		if s.Plugin == "" && loaded[key] {
			continue
		}
		if s.Plugin == "" {
			loaded[key] = true
		}
		kept = append(kept, s)
	}
	sort.SliceStable(kept, func(i, j int) bool {
		if kept[i].Configuration != kept[j].Configuration {
			return kept[i].Configuration < kept[j].Configuration
		}
		return kept[i].Path < kept[j].Path
	})
	return kept
}

// pluginAt is the plugin a placement of node is inside, with the install
// that holds it: the plugin of the skill's origin and its placement whose
// folder holds the path.
func (inv *Inventory) pluginAt(node *Skill, p Placement) (Plugin, PluginPlacement, bool) {
	if node.Origin.Kind != OriginPlugin {
		return Plugin{}, PluginPlacement{}, false
	}
	for _, plugin := range inv.Plugins {
		if plugin.LogicalID != node.Origin.Plugin {
			continue
		}
		for _, at := range plugin.Placements {
			if p.Path == at.Path || strings.HasPrefix(p.Path, at.Path+string(filepath.Separator)) {
				return plugin, at, true
			}
		}
	}
	return Plugin{}, PluginPlacement{}, false
}
