// Package packarchive converts packs to and from a portable zip: pack.json plus the compressed media under media/.
package packarchive

import (
	"github.com/holdennekt/sgame/backend/internal/domain"
)

const (
	FormatVersion = 1
	ManifestName  = "pack.json"
	MediaDir      = "media/"
)

// Pack is the pack.json schema. Storage keys never appear in it: attachments point at files inside the zip.
type Pack struct {
	FormatVersion int                `json:"formatVersion"`
	Name          string             `json:"name"`
	Type          domain.PrivacyType `json:"type"`
	Rounds        []Round            `json:"rounds"`
	FinalRound    FinalRound         `json:"finalRound"`
}

type Round struct {
	Name       string     `json:"name"`
	Categories []Category `json:"categories"`
}

type Category struct {
	Name      string     `json:"name"`
	Comment   *string    `json:"comment,omitempty"`
	Questions []Question `json:"questions"`
}

type Question struct {
	Value      int                 `json:"value"`
	Type       domain.QuestionType `json:"type"`
	Text       *string             `json:"text,omitempty"`
	Attachment *Attachment         `json:"attachment,omitempty"`
	Answers    []string            `json:"answers"`
	Comment    *Comment            `json:"comment,omitempty"`
}

type Comment struct {
	Text       *string     `json:"text,omitempty"`
	Attachment *Attachment `json:"attachment,omitempty"`
}

type FinalRound struct {
	Categories []FinalRoundCategory `json:"categories"`
}

type FinalRoundCategory struct {
	Name     string             `json:"name"`
	Question FinalRoundQuestion `json:"question"`
}

type FinalRoundQuestion struct {
	Text       *string     `json:"text,omitempty"`
	Attachment *Attachment `json:"attachment,omitempty"`
	Answers    []string    `json:"answers"`
	Comment    *Comment    `json:"comment,omitempty"`
}

type Attachment struct {
	File     string          `json:"file"`
	Type     domain.FileType `json:"type"`
	MimeType string          `json:"mimeType"`
	Duration float64         `json:"duration"`
}

// Content is what both packs and drafts carry; it is the unit that gets exported and imported.
type Content struct {
	Name       string
	Type       domain.PrivacyType
	Rounds     []domain.Round
	FinalRound domain.FinalRound
}

// toArchive converts content, mapping each attachment through att; att returns nil to drop one.
func toArchive(c Content, att func(*domain.Attachment) *Attachment) Pack {
	comment := func(dc *domain.Comment) *Comment {
		if dc == nil {
			return nil
		}
		return &Comment{Text: dc.Text, Attachment: att(dc.Attachment)}
	}

	p := Pack{FormatVersion: FormatVersion, Name: c.Name, Type: c.Type, Rounds: []Round{}}
	for _, r := range c.Rounds {
		round := Round{Name: r.Name, Categories: []Category{}}
		for _, cat := range r.Categories {
			category := Category{Name: cat.Name, Comment: cat.Comment, Questions: []Question{}}
			for _, q := range cat.Questions {
				category.Questions = append(category.Questions, Question{
					Value:      q.Value,
					Type:       q.Type,
					Text:       q.Text,
					Attachment: att(q.Attachment),
					Answers:    q.Answers,
					Comment:    comment(q.Comment),
				})
			}
			round.Categories = append(round.Categories, category)
		}
		p.Rounds = append(p.Rounds, round)
	}
	p.FinalRound.Categories = []FinalRoundCategory{}
	for _, cat := range c.FinalRound.Categories {
		q := cat.Question
		p.FinalRound.Categories = append(p.FinalRound.Categories, FinalRoundCategory{
			Name: cat.Name,
			Question: FinalRoundQuestion{
				Text:       q.Text,
				Attachment: att(q.Attachment),
				Answers:    q.Answers,
				Comment:    comment(q.Comment),
			},
		})
	}
	return p
}

// toContent is the inverse of toArchive; it restores the round/category/index fields the archive leaves implicit.
func toContent(p Pack, att func(*Attachment) *domain.Attachment) Content {
	comment := func(ac *Comment) *domain.Comment {
		if ac == nil {
			return nil
		}
		return &domain.Comment{Text: ac.Text, Attachment: att(ac.Attachment)}
	}

	c := Content{Name: p.Name, Type: p.Type, Rounds: []domain.Round{}}
	for _, r := range p.Rounds {
		round := domain.Round{Name: r.Name, Categories: []domain.Category{}}
		for _, cat := range r.Categories {
			category := domain.Category{Name: cat.Name, Comment: cat.Comment, Questions: []domain.Question{}}
			for i, q := range cat.Questions {
				category.Questions = append(category.Questions, domain.Question{
					HiddenQuestion: domain.HiddenQuestion{Round: r.Name, Category: cat.Name, Index: i, Value: q.Value},
					Type:           q.Type,
					Text:           q.Text,
					Attachment:     att(q.Attachment),
					Answers:        nonNil(q.Answers),
					Comment:        comment(q.Comment),
				})
			}
			round.Categories = append(round.Categories, category)
		}
		c.Rounds = append(c.Rounds, round)
	}
	c.FinalRound.Categories = []domain.FinalRoundCategory{}
	for _, cat := range p.FinalRound.Categories {
		q := cat.Question
		c.FinalRound.Categories = append(c.FinalRound.Categories, domain.FinalRoundCategory{
			HiddenFinalRoundCategory: domain.HiddenFinalRoundCategory{Name: cat.Name},
			Question: domain.FinalRoundQuestion{
				HiddenFinalRoundQuestion: domain.HiddenFinalRoundQuestion{Category: cat.Name, Text: q.Text, Attachment: att(q.Attachment)},
				Answers:                  nonNil(q.Answers),
				Comment:                  comment(q.Comment),
			},
		})
	}
	return c
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}
