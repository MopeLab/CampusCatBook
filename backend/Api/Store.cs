using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

public sealed partial class Store(DbContextOptions<Store> options)
    : IdentityDbContext<IdentityUser<Guid>, IdentityRole<Guid>, Guid>(options)
{
}

public sealed class Storage(IConfiguration config)
{
    public string Root { get; } = Path.GetFullPath(config["MediaRoot"] ?? "media");

    public bool Writable()
    {
        try
        {
            Directory.CreateDirectory(Root);
            using var file = new FileStream(Path.Combine(Root, Guid.NewGuid().ToString()),
                FileMode.CreateNew, FileAccess.Write, FileShare.None, 1, FileOptions.DeleteOnClose);
            file.WriteByte(0);
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return false; }
    }
}
