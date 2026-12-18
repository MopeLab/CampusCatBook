using Microsoft.EntityFrameworkCore;

public sealed record Settings(int Id, long Version, string SchoolName, string DisplayName,
    Guid? LogoId, string Theme, string PrimaryColor)
{
    public string ImageProvider { get; init; } = ImageStorage.Local;
    public bool ImageCacheEnabled { get; init; } = true;
    public int ImageCacheSeconds { get; init; } = ImageStorage.DefaultCacheSeconds;
    public string AboutFooter { get; init; } = "";
    public string? CardSections { get; init; }
    public string NoticeTitle { get; init; } = SchoolCards.DefaultNoticeTitle;
    public string NoticeBody { get; init; } = "[]";
    public string AboutTitle { get; init; } = SchoolCards.DefaultAboutTitle;
    public string AboutBody { get; init; } = SchoolCards.DefaultAboutBody;
    public string ContactText { get; init; } = "";
    public string CopyText { get; init; } = "";
    public Guid? ContactImageId { get; init; }
    public Guid? AboutLogoId { get; init; }
    public bool UseSchoolLogoOnAbout { get; init; } = true;
}
public sealed record Submission(long Id, DateTime CreatedAt, string Kind, string Title, string Content,
    string Location, string Contact, string? Diagnostics, Guid[] Images, string? PhotoCredit);

public sealed record Campus(Guid Id, string Name, string SearchName, bool Enabled, int Position);
public sealed record Coat(string Code, string Label, int Position, string Guide);
public sealed record Asset(Guid Id, Guid Author, DateTime CreatedAt, string Purpose, int Width, int Height, long Bytes);
public sealed record Audit(Guid Id, Guid ObjectId, Guid Actor, string Action, long Version, DateTime Time);
public sealed record TemperamentOption(string Value);

public sealed class Cat
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public long Version { get; set; } = 1;
    public DateTime? FirstPublishedAt { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public List<Revision> Revisions { get; set; } = [];
}

public sealed class Revision
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CatId { get; set; }
    public Guid Author { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? PublishedAt { get; set; }
    public bool Live { get; set; }
    public string Name { get; set; } = "";
    public string SearchName { get; set; } = "";
    public Guid? CampusId { get; set; }
    public string? CoatColor { get; set; }
    public string Marks { get; set; } = "";
    public string Bio { get; set; } = "";
    public string? Location { get; set; }
    public string? Gender { get; set; }
    public bool Adoptable { get; set; }
    public string NeuterStatus { get; set; } = CatNeuterStatus.Unknown;
    public DateOnly? NeuterDate { get; set; }
    public string? Notes { get; set; }
    public string? Temperament { get; set; }
    public string LifeStatus { get; set; } = CatLifeStatus.Healthy;
    public DateOnly? StatusDate { get; set; }
    public string? StatusNote { get; set; }
    public string CustomFieldsJson { get; set; } = "[]";
    public string[] Aliases { get; set; } = [];
    public string[] SearchAliases { get; set; } = [];
    public List<Photo> Photos { get; set; } = [];
    public List<CatRelation> Relations { get; set; } = [];
}

public sealed record Photo(Guid RevisionId, Guid AssetId, int Position);
public sealed record CatRelation(Guid RevisionId, Guid TargetCatId, string Type, string ReverseType,
    string? Label, string? ReverseLabel);

public sealed partial class Store
{
    public DbSet<Cat> Cats => Set<Cat>();
    public DbSet<Revision> Revisions => Set<Revision>();
    public DbSet<Campus> Campuses => Set<Campus>();
    public DbSet<Coat> Coats => Set<Coat>();
    public DbSet<Asset> Assets => Set<Asset>();
    public DbSet<TemperamentOption> TemperamentOptions => Set<TemperamentOption>();

    protected override void OnModelCreating(ModelBuilder m)
    {
        base.OnModelCreating(m);
        var users = m.Entity<Microsoft.AspNetCore.Identity.IdentityUser<Guid>>();
        users.Property<bool>("Disabled").HasDefaultValue(false);
        users.Property<long>("AccountVersion").HasDefaultValue(1L);
        m.Entity<Settings>().ToTable(t => t.HasCheckConstraint("singleton", "\"Id\" = 1"))
            .HasData(new Settings(1, 1, "示例大学", "校猫志", null, "default", "#236552"));
        m.Entity<Settings>().HasOne<Asset>().WithMany().HasForeignKey(s => s.LogoId).OnDelete(DeleteBehavior.Restrict);
        m.Entity<Settings>().HasOne<Asset>().WithMany().HasForeignKey(s => s.AboutLogoId).OnDelete(DeleteBehavior.Restrict);
        m.Entity<Settings>().HasOne<Asset>().WithMany().HasForeignKey(s => s.ContactImageId).OnDelete(DeleteBehavior.Restrict);
        m.Entity<Submission>().Property(s => s.PhotoCredit).HasMaxLength(60);
        m.Entity<Submission>().Property(s => s.Diagnostics).HasColumnType("jsonb");
        m.Entity<Settings>().Property(s => s.ImageProvider).HasDefaultValue(ImageStorage.Local);
        m.Entity<Settings>().Property(s => s.ImageCacheSeconds).HasDefaultValue(ImageStorage.DefaultCacheSeconds);
        m.Entity<Settings>().Property(s => s.ImageCacheEnabled).HasDefaultValue(true).HasSentinel(true);
        m.Entity<Settings>().Property(s => s.AboutFooter).HasMaxLength(300).HasDefaultValue("");
        m.Entity<Settings>().Property(s => s.CardSections).HasColumnType("jsonb");
        m.Entity<Settings>().Property(s => s.NoticeTitle).HasMaxLength(60).HasDefaultValue(SchoolCards.DefaultNoticeTitle);
        m.Entity<Settings>().Property(s => s.NoticeBody).HasColumnType("jsonb").HasDefaultValue("[]");
        m.Entity<Settings>().Property(s => s.AboutTitle).HasMaxLength(60).HasDefaultValue(SchoolCards.DefaultAboutTitle);
        m.Entity<Settings>().Property(s => s.AboutBody).HasColumnType("jsonb").HasDefaultValue(SchoolCards.DefaultAboutBody);
        m.Entity<Settings>().Property(s => s.UseSchoolLogoOnAbout).HasDefaultValue(true).HasSentinel(true);
        m.Entity<Campus>().Property<bool>("EverUsed").HasDefaultValue(false);
        m.Entity<Campus>().HasIndex(c => c.SearchName).IsUnique();
        m.Entity<Campus>().HasData(new Campus(Guid.Parse("00000000-0000-4000-8000-000000000001"), "主校区", "主校区", true, 0));
        m.Entity<Coat>().HasKey(c => c.Code);
        m.Entity<Coat>().HasData(
            new Coat("orange", "橘系", 0, "橘或奶油色为主，包括橘白和带条纹的橘猫。"),
            new Coat("tabby", "虎斑", 1, "身上有明显条纹、旋纹或斑点，包括棕狸花、银虎斑和虎斑加白。"),
            new Coat("calico", "三花／玳瑁", 2, "橘色和黑色交错成斑块，有无白色都归此类；也包括浅灰与奶油色交错的猫。"),
            new Coat("black", "黑", 3, "远看全身以黑色为主，少量白毛仍归黑色。"),
            new Coat("black-white", "黑白", 4, "黑色和白色形成明显色块，包括奶牛猫和有明显白胸、白脚的黑猫。"),
            new Coat("white", "白", 5, "远看接近全白，只有很小的杂色斑也可归此类。"),
            new Coat("gray", "灰系", 6, "有色部分以均匀的蓝灰或浅灰为主，可带白斑；有明显条纹的归虎斑。"),
            new Coat("colorpoint", "重点色", 7, "身体浅，脸、耳朵、尾巴等部位明显较深；深色处带条纹也归此类。"),
            new Coat("other", "其他", 8, "能看清花色，但不符合前面的类型，例如少见的纯巧克力棕。"),
            new Coat("unknown", "未知", 9, "照片或观察信息不足，暂时无法判断。"));
        m.Entity<Audit>().HasIndex(a => new { a.ObjectId, a.Version }).IsUnique();
        m.Entity<TemperamentOption>().HasKey(option => option.Value);
        m.Entity<TemperamentOption>().Property(option => option.Value).HasMaxLength(200);
        m.Entity<Cat>().Property(c => c.Id).ValueGeneratedNever();
        m.Entity<Cat>().Property(c => c.Version).IsConcurrencyToken();
        m.Entity<Cat>().HasIndex(c => new { c.FirstPublishedAt, c.Id });
        m.Entity<Cat>().HasMany(c => c.Revisions).WithOne().HasForeignKey(r => r.CatId);
        var revision = m.Entity<Revision>();
        revision.Property(r => r.Id).ValueGeneratedNever();
        revision.HasIndex(r => r.CatId, "one_live").IsUnique().HasFilter("\"Live\"");
        revision.HasIndex(r => r.CatId, "one_draft").IsUnique().HasFilter("\"PublishedAt\" IS NULL");
        revision.Property(r => r.LifeStatus).HasMaxLength(12).HasDefaultValue(CatLifeStatus.Healthy);
        revision.Property(r => r.Location).HasMaxLength(200);
        revision.Property(r => r.Gender).HasMaxLength(7);
        revision.Property(r => r.Adoptable).HasDefaultValue(false);
        revision.Property(r => r.NeuterStatus).HasMaxLength(10).HasDefaultValue(CatNeuterStatus.Unknown);
        revision.Property(r => r.Notes).HasMaxLength(500);
        revision.Property(r => r.Temperament).HasMaxLength(200);
        revision.ToTable(t => t.HasCheckConstraint("valid_gender", CatGender.CheckConstraint));
        revision.ToTable(t => t.HasCheckConstraint("valid_neuter_status", CatNeuterStatus.CheckConstraint));
        revision.ToTable(t => t.HasCheckConstraint("neuter_date_requires_neutered", $"\"NeuterDate\" IS NULL OR \"NeuterStatus\" = '{CatNeuterStatus.Neutered}'"));
        revision.Property(r => r.StatusNote).HasMaxLength(200);
        revision.Property(r => r.CustomFieldsJson).HasColumnType("jsonb").HasDefaultValueSql("'[]'::jsonb");
        revision.HasIndex(r => r.LifeStatus).HasFilter("\"Live\"");
        revision.ToTable(t => t.HasCheckConstraint("valid_life_status", CatLifeStatus.CheckConstraint));
        revision.ToTable(t => t.HasCheckConstraint("adoptable_requires_eligible_status", CatLifeStatus.AdoptionCheckConstraint));
        revision.ToTable(t => t.HasCheckConstraint("live_is_published", "NOT \"Live\" OR (\"PublishedAt\" IS NOT NULL AND \"CampusId\" IS NOT NULL AND \"CoatColor\" IS NOT NULL AND length(\"Name\") > 0)"));
        revision.HasOne<Campus>().WithMany().HasForeignKey(r => r.CampusId).OnDelete(DeleteBehavior.Restrict);
        revision.HasOne<Coat>().WithMany().HasForeignKey(r => r.CoatColor).OnDelete(DeleteBehavior.Restrict);
        revision.HasMany(r => r.Photos).WithOne().HasForeignKey(p => p.RevisionId);
        m.Entity<Photo>().HasKey(p => new { p.RevisionId, p.AssetId });
        m.Entity<Photo>().HasIndex(p => new { p.RevisionId, p.Position }).IsUnique();
        m.Entity<Photo>().HasOne<Asset>().WithMany().HasForeignKey(p => p.AssetId).OnDelete(DeleteBehavior.Restrict);
        revision.HasMany(r => r.Relations).WithOne().HasForeignKey(r => r.RevisionId);
        var relation = m.Entity<CatRelation>().ToTable("CatRelations", table =>
            table.HasCheckConstraint("valid_relation_roles", Catalog.RelationRoles));
        relation.HasKey(r => new { r.RevisionId, r.TargetCatId });
        relation.HasIndex(r => new { r.TargetCatId, r.RevisionId });
        relation.Property(r => r.Type).HasMaxLength(8);
        relation.Property(r => r.ReverseType).HasMaxLength(8);
        relation.Property(r => r.Label).HasMaxLength(40);
        relation.Property(r => r.ReverseLabel).HasMaxLength(40);
        relation.HasOne<Cat>().WithMany().HasForeignKey(r => r.TargetCatId).OnDelete(DeleteBehavior.Restrict);
    }
}
