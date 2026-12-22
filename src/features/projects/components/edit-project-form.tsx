"use client";

import { z } from "zod";
import { useRef } from "react";
import Image from "next/image";
import { useForm } from "react-hook-form";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeftIcon, ImageIcon } from "lucide-react";

import { toast } from "sonner";
import { checkImageFile } from "@/lib/image-upload";
import { imageFieldForSubmit } from "@/lib/image-field";
import { IMAGE_ACCEPT } from "@/lib/limits";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/hooks/use-confirm";
import { useGetTasks } from "@/features/tasks/api/use-get-tasks";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DottedSeparator } from "@/components/dotted-separator";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";

import { Project } from "../types";
import { updateProjectSchema } from "../schemas";

/** The settings form edits name and icon; privacy is managed on the project members panel. */
const projectFormSchema = updateProjectSchema.omit({ isPrivate: true });
import { useUpdateProject } from "../api/use-update-project";
import { useDeleteProject } from "../api/use-delete-project";

interface EditProjectFormProps {
  /** Only workspace admins may delete a project (enforced by the API). */
  canDelete?: boolean;
  /** Project admins edit settings (project.settings.edit); others see them read-only. */
  canEdit?: boolean;
  onCancel?: () => void;
  initialValues: Project;
};

/** What deleting a project removes (deleteProjectCascade), with the story count when known. */
export function projectDeleteMessage(storyCount: number | undefined) {
  const tail = "This can't be undone.";
  if (storyCount === 0) return `It has no stories. ${tail}`;
  if (storyCount === 1) return `Its 1 story, with its comments and notifications, is deleted too. ${tail}`;
  if (storyCount === undefined) return `All of its stories, with their comments and notifications, are deleted too. ${tail}`;
  return `All ${storyCount} of its stories, with their comments and notifications, are deleted too. ${tail}`;
}

export const EditProjectForm = ({ onCancel, initialValues, canDelete = false, canEdit = true }: EditProjectFormProps) => {
  const router = useRouter();
  const { mutate, isPending } = useUpdateProject();
  const {
    mutate: deleteProject,
    isPending: isDeletingProject
  } = useDeleteProject();

  // QA-17: name the project and say what goes with it, with the story count.
  const storyCount = useGetTasks({ workspaceId: initialValues.workspaceId, projectId: initialValues.$id, limit: 1, enabled: canDelete }).data?.total;
  const [DeleteDialog, confirmDelete] = useConfirm(
    `Delete "${initialValues.name}"?`,
    projectDeleteMessage(storyCount),
    "destructive",
  );

  const inputRef = useRef<HTMLInputElement>(null);

  const form = useForm<z.infer<typeof projectFormSchema>>({
    resolver: zodResolver(projectFormSchema),
    defaultValues: {
      ...initialValues,
      image: initialValues.imageUrl ?? "",
    },
  });

  const handleDelete = async () => {
    const ok = await confirmDelete();

    if (!ok) return;

    deleteProject({
      param: { projectId: initialValues.$id },
    }, {
      onSuccess: () => {
        window.location.href = `/workspaces/${initialValues.workspaceId}`;
      },
    });
  };

  const onSubmit = (values: z.infer<typeof projectFormSchema>) => {
    const finalValues = {
      ...values,
      image: imageFieldForSubmit(values.image, initialValues.imageUrl),
    };

    mutate({
      form: finalValues,
      param: { projectId: initialValues.$id }
    });
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const problem = checkImageFile(file);
      if (problem) {
        toast.error(problem);
        e.target.value = "";
        return;
      }
      form.setValue("image", file);
    }
  };

  return (
    <div className="flex flex-col gap-y-4">
      <DeleteDialog />
      <Card className="w-full h-full border-none shadow-none">
        <CardHeader className="flex flex-row items-center gap-x-4 p-7 space-y-0">
          <Button size="sm" variant="secondary" onClick={onCancel ? onCancel : () => router.push(`/workspaces/${initialValues.workspaceId}/projects/${initialValues.$id}`)}>
            <ArrowLeftIcon className="size-4 mr-2" />
            Back
          </Button>
          <CardTitle className="text-xl font-bold">
            {initialValues.name}
          </CardTitle>
        </CardHeader>
        <div className="px-7">
          <DottedSeparator />
        </div>
        <CardContent className="p-7">
          <Form {...form}>
            {!canEdit && (
              <p className="mb-4 rounded-md bg-muted p-3 text-sm text-muted-foreground">Only project admins can change these settings.</p>
            )}
            <form onSubmit={form.handleSubmit(onSubmit)}>
              <fieldset disabled={!canEdit} className="flex flex-col gap-y-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Project Name
                      </FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          placeholder="Enter project name"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="image"
                  render={({ field }) => (
                    <div className="flex flex-col gap-y-2">
                      <div className="flex items-center gap-x-5">
                        {field.value &&
                        !(
                          typeof field.value === "string" &&
                          field.value.startsWith("[object ")
                        ) ? (
                          <div className="size-[72px] relative rounded-md overflow-hidden">
                            <Image
                              alt="Logo"
                              fill
                              className="object-cover"
                              src={
                                field.value instanceof File
                                  ? URL.createObjectURL(field.value)
                                  : field.value
                              }
                            />
                          </div>
                        ) : (
                          <Avatar className="size-[72px]">
                            <AvatarFallback>
                              <ImageIcon className="size-[36px] text-neutral-400" />
                            </AvatarFallback>
                          </Avatar>
                        )}
                        <div className="flex flex-col">
                          <p className="text-sm">Project Icon</p>
                          <p className="text-sm text-muted-foreground">
                            PNG, JPEG, GIF or WebP, max 1 MB
                          </p>
                          <input
                            className="hidden"
                            type="file"
                            accept={IMAGE_ACCEPT}
                            ref={inputRef}
                            onChange={handleImageChange}
                            disabled={isPending}
                          />
                          {field.value ? (
                            <Button
                              type="button"
                              disabled={isPending}
                              variant="destructive"
                              size="xs"
                              className="w-fit mt-2"
                              onClick={() => {
                                field.onChange(null);
                                if (inputRef.current) {
                                  inputRef.current.value = "";
                                }
                              }}
                            >
                              Remove Image
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              disabled={isPending}
                              variant="teritary"
                              size="xs"
                              className="w-fit mt-2"
                              onClick={() => inputRef.current?.click()}
                            >
                              Upload Image
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                />
              </fieldset>
              <DottedSeparator className={cn("py-7", !canEdit && "hidden")} />
              <div className={cn("flex items-center justify-between", !canEdit && "hidden")}>
                <Button
                  type="button"
                  size="lg"
                  variant="secondary"
                  onClick={onCancel}
                  disabled={isPending}
                  className={cn(!onCancel && "invisible")}
                >
                  Cancel
                </Button>
                <Button
                  disabled={isPending}
                  type="submit"
                  size="lg"
                >
                  Save Changes
                </Button>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>

      {canDelete ? (
      <Card className="w-full h-full border-none shadow-none">
        <CardContent className="p-7">
          <div className="flex flex-col">
           <h3 className="font-bold">Danger Zone</h3>
           <p className="text-sm text-muted-foreground">
             Deleting a project is irreversible and will remove all associated data.
           </p>
           <DottedSeparator className="py-7" />
           <Button
            className="mt-6 w-fit ml-auto"
            size="sm"
            variant="destructive"
            type="button"
            disabled={isPending || isDeletingProject}
            onClick={handleDelete}
           >
            Delete Project
           </Button>
          </div>
        </CardContent>
      </Card>
      ) : (
        <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">Only workspace admins can delete a project.</p>
      )}
    </div>
  );
};